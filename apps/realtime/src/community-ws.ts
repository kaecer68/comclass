import type { FastifyRequest } from 'fastify';
import { jwtVerify } from 'jose';
import { z } from 'zod';
import type { WebSocket } from 'ws';
import {
  CommunityClientMessageSchema,
  COMMUNITY_WS_TOKEN_SCOPE,
} from '@comclass/contracts';
import type { CommunityServerMessage } from '@comclass/contracts';
import type { CommunityEventBus } from './community-pubsub.js';
import type {
  CommunityAuthorizeInput,
  CommunityAuthorizeResult,
  CommunityPersistInput,
  CommunityPersistResult,
} from './community-store.js';

const CommunityWsClaimsSchema = z.object({
  sub: z.string().min(1),
  orgId: z.string().min(1),
  role: z.string().min(1),
  scope: z.literal(COMMUNITY_WS_TOKEN_SCOPE),
  groupId: z.string().uuid(),
});

export interface CommunityRealtimeDeps {
  jwtSecret: string;
  eventBus: CommunityEventBus;
  authorize: (input: CommunityAuthorizeInput) => Promise<CommunityAuthorizeResult>;
  persistMessage: (input: CommunityPersistInput) => Promise<CommunityPersistResult>;
}

function send(socket: WebSocket, payload: CommunityServerMessage): void {
  if (socket.readyState === 1) socket.send(JSON.stringify(payload));
}

function sendError(
  socket: WebSocket,
  code: string,
  message: string,
  clientMutationId?: string,
): void {
  send(socket, {
    type: 'community.error',
    code,
    message,
    ...(clientMutationId ? { clientMutationId } : {}),
  });
}

export async function attachCommunitySocket(
  socket: WebSocket,
  request: FastifyRequest,
  deps: CommunityRealtimeDeps,
): Promise<void> {
  const groupId = (request.params as { groupId?: string }).groupId ?? '';
  const token = (request.query as { token?: string }).token;
  if (!groupId || !token) {
    socket.close(4401, 'Missing token');
    return;
  }
  let claims: z.infer<typeof CommunityWsClaimsSchema>;
  try {
    const verified = await jwtVerify(
      token,
      new TextEncoder().encode(deps.jwtSecret),
      { algorithms: ['HS256'] },
    );
    claims = CommunityWsClaimsSchema.parse(verified.payload);
  } catch {
    socket.close(4401, 'Invalid token');
    return;
  }
  if (claims.groupId !== groupId) {
    socket.close(4401, 'Group mismatch');
    return;
  }
  const authorizeInput: CommunityAuthorizeInput = {
    sub: claims.sub,
    orgId: claims.orgId,
    role: claims.role,
    groupId,
  };
  let auth: CommunityAuthorizeResult;
  try {
    auth = await deps.authorize(authorizeInput);
  } catch {
    socket.close(1011, 'Authorize failed');
    return;
  }
  if (!auth.allowed) {
    socket.close(auth.reason === 'NOT_FOUND' ? 4404 : 4403, auth.reason);
    return;
  }
  let unsubscribe: (() => Promise<void>) | null = null;
  try {
    unsubscribe = await deps.eventBus.subscribe(groupId, (event) => {
      send(socket, event);
    });
  } catch {
    socket.close(1011, 'Subscribe failed');
    return;
  }
  send(socket, { type: 'community.ready', groupId, latestMessageAt: null });

  let queue: Promise<void> = Promise.resolve();
  socket.on('message', (raw) => {
    queue = queue.then(
      () => handleMessage(raw.toString()),
      () => handleMessage(raw.toString()),
    );
  });
  socket.on('close', () => {
    if (unsubscribe) void unsubscribe().catch(() => undefined);
  });

  async function handleMessage(raw: string): Promise<void> {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      sendError(socket, 'VALIDATION_ERROR', '訊息必須是合法 JSON');
      return;
    }
    const parsed = CommunityClientMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      sendError(socket, 'VALIDATION_ERROR', 'WebSocket 指令格式錯誤');
      return;
    }
    const command = parsed.data;
    if (command.type === 'community.ping') {
      send(socket, { type: 'community.ready', groupId, latestMessageAt: null });
      return;
    }
    if (command.type !== 'community.message.send') return;
    let current: CommunityAuthorizeResult;
    try {
      current = await deps.authorize(authorizeInput);
    } catch {
      sendError(socket, 'INTERNAL_ERROR', '權限檢查失敗', command.clientMutationId);
      return;
    }
    if (!current.allowed) {
      sendError(socket, 'FORBIDDEN', '無權存取此群組', command.clientMutationId);
      return;
    }
    if (current.isClosed) {
      sendError(socket, 'CONFLICT', '群組已到期關閉，僅可檢視', command.clientMutationId);
      return;
    }
    if (current.mode === 'announcement' && current.memberRole === 'student') {
      sendError(socket, 'FORBIDDEN', '公告模式僅教師可發言', command.clientMutationId);
      return;
    }
    let result: CommunityPersistResult;
    try {
      result = await deps.persistMessage({
        orgId: current.orgId,
        groupId: current.groupId,
        senderUserId: current.userId,
        senderDisplayName: current.displayName,
        senderRole: current.memberRole,
        clientMutationId: command.clientMutationId,
        content: command.content,
        attachmentIds: command.attachmentIds,
      });
    } catch {
      sendError(socket, 'INTERNAL_ERROR', '訊息儲存失敗', command.clientMutationId);
      return;
    }
    if (!result.ok) {
      sendError(socket, result.code, result.message, command.clientMutationId);
      return;
    }
    if (result.created) {
      await deps.eventBus.publish(groupId, {
        type: 'community.message.created',
        message: result.message,
      });
    } else {
      send(socket, {
        type: 'community.message.created',
        message: result.message,
        deduplicated: true,
      });
    }
  }
}
