#!/usr/bin/env node
/**
 * M10-A 三校合班 116 端點全場景壓測（本機隔離環境）。
 * 覆蓋：Bridge 邀請加入、WS 長連線、control.goto_block 廣播延遲、
 * 30% 學生斷網 15 秒後同時重連與作答冪等、隱私投影與跨校主講移交／收回、
 * 白板 15 人 Yjs 並發同步。
 */
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Client as PgClient } from 'pg';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';

const API_BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:18080';
const WS_BASE_URL = process.env.WS_BASE_URL || 'ws://127.0.0.1:18080';
const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgres://comclass_app:comclass_app@127.0.0.1:55432/comclass_test';
const REPORT_PATH =
  process.env.REPORT_PATH || 'docs/progress/m10a-bridge-116-report.json';
const REALTIME_HEALTH_URLS = (process.env.REALTIME_HEALTH_URLS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const REALTIME_WS_URLS = (
  process.env.REALTIME_WS_URLS ||
  REALTIME_HEALTH_URLS.map((url) => url.replace(/^http/, 'ws')).join(',')
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const GOTO_ROUNDS = Number(process.env.GOTO_ROUNDS || 6);
const DROP_RATIO = Number(process.env.DROP_RATIO || 0.3);
const DROP_DURATION_MS = Number(process.env.DROP_DURATION_MS || 15_000);
const GOTO_P95_BUDGET_MS = Number(process.env.GOTO_P95_BUDGET_MS || 300);
const WHITEBOARD_CLIENTS = Number(process.env.WHITEBOARD_CLIENTS || 15);
const WHITEBOARD_ROUNDS = Number(process.env.WHITEBOARD_ROUNDS || 5);
const WHITEBOARD_P95_BUDGET_MS = Number(process.env.WHITEBOARD_P95_BUDGET_MS || 150);
const TOTAL_STUDENTS = 90;
const TOTAL_OBSERVERS = 15;
const TOTAL_FIELDS = 5;
const TOTAL_PROJECTORS = 3;
const TEACHER_ONLY_SECRET = '教師機密筆記-M10A';
const SPEAKER_NOTE_SECRET = '教師備忘-M10A';
const WHISPER_SECRET = '祕密耳語-M10A';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function percentile(values, ratio) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function summary(values) {
  if (values.length === 0) return { count: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  return {
    count: values.length,
    p50Ms: Number(percentile(values, 0.5).toFixed(2)),
    p95Ms: Number(percentile(values, 0.95).toFixed(2)),
    p99Ms: Number(percentile(values, 0.99).toFixed(2)),
    maxMs: Number(Math.max(...values).toFixed(2)),
  };
}

async function apiRequest(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${method} ${path} -> ${response.status}: ${JSON.stringify(payload)}`);
  }
  return payload;
}

async function registerOrg(stamp, prefix, displayName) {
  return apiRequest('/api/v1/auth/register', {
    method: 'POST',
    body: {
      orgName: `M10A ${prefix} 學校 ${stamp}`,
      orgSlug: `m10a-${prefix}-${stamp}`.slice(0, 40),
      email: `m10a-${prefix}-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName,
    },
  });
}

async function login(email, password) {
  return apiRequest('/api/v1/auth/login', { method: 'POST', body: { email, password } });
}

const forbiddenNames = new Set();

function findLeaks(value, path, leaks, names) {
  if (value === null || value === undefined) return;
  if (typeof value === 'string') {
    if (names.some((name) => value.includes(name))) leaks.push(`${path}:real-name`);
    if (value.includes(TEACHER_ONLY_SECRET)) leaks.push(`${path}:teacherOnlyNotes`);
    if (value.includes(SPEAKER_NOTE_SECRET)) leaks.push(`${path}:speakerNotes`);
    if (value.includes(WHISPER_SECRET)) leaks.push(`${path}:whisper`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => findLeaks(item, `${path}[${index}]`, leaks, names));
    return;
  }
  if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'teacherOnlyNotes' || key === 'speakerNotes') leaks.push(`${path}.${key}`);
      if (key === 'correctIndex' || key === 'correctIndexes' || key === 'acceptedAnswers') {
        leaks.push(`${path}.${key}`);
      }
      if (key === 'whispers' || key === 'forwardedHands') leaks.push(`${path}.${key}`);
      if (key === 'submissions' || key === 'mySubmission') leaks.push(`${path}.${key}`);
      findLeaks(item, `${path}.${key}`, leaks, names);
    }
  }
}

class LoadClient {
  constructor({ role, label, wsToken, index }) {
    this.role = role;
    this.label = label;
    this.wsToken = wsToken;
    this.index = index;
    this.socket = null;
    this.snapshot = null;
    this.snapshotAt = 0;
    this.snapshotHistory = [];
    this.pending = new Map();
    this.waiters = [];
    this.closed = false;
    this.intentionalClose = false;
    this.closeCodes = [];
    this.errors = [];
    this.privacyViolations = [];
    this.snapshotsScanned = 0;
    this.connectedAt = 0;
    this.lastMessageAt = 0;
  }

  connect(timeoutMs = 20_000) {
    return new Promise((resolve, reject) => {
      const started = performance.now();
      const url = `${WS_BASE_URL}/ws/sessions/${this.sessionId || ''}?token=${encodeURIComponent(this.wsToken)}&session=${encodeURIComponent(this.sessionId || '')}`;
      const socket = new WebSocket(url);
      this.socket = socket;
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`${this.label} connect timeout (${timeoutMs}ms)`));
      }, timeoutMs);

      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve({ latencyMs: performance.now() - started });
      };

      socket.on('open', () => {
        this.connectedAt = performance.now();
      });
      socket.on('message', (data) => {
        if (this.socket !== socket) return;
        this.handleMessage(data, () => finish());
      });
      socket.on('error', (error) => {
        this.errors.push(String(error));
        if (!settled) finish(error instanceof Error ? error : new Error(String(error)));
      });
      socket.on('close', (code, reason) => {
        this.closeCodes.push({ code, reason: String(reason) });
        if (this.socket === socket) this.closed = true;
        if (!settled) finish(new Error(`${this.label} closed before snapshot: ${code}`));
      });
    });
  }

  setSessionId(sessionId) {
    this.sessionId = sessionId;
  }

  handleMessage(data, onFirstSnapshot) {
    let message;
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    this.lastMessageAt = performance.now();
    if (message.type === 'ack') {
      const pending = this.pending.get(message.requestId);
      if (!pending) return;
      this.pending.delete(message.requestId);
      clearTimeout(pending.timer);
      pending.resolve(message);
      return;
    }
    if (message.type !== 'state.snapshot') return;
    const snapshot = message.state;
    this.snapshot = snapshot;
    this.snapshotAt = performance.now();
    this.snapshotHistory.push({ at: this.snapshotAt, version: snapshot.version, activeBlockId: snapshot.activeBlockId, snapshot });
    if (this.snapshotHistory.length > 12) this.snapshotHistory.shift();
    if (this.role === 'projector' || this.role === 'observer') this.scanPrivacy(snapshot);
    const waiters = [...this.waiters];
    this.waiters = [];
    for (const waiter of waiters) {
      if (waiter.predicate(snapshot)) {
        clearTimeout(waiter.timer);
        waiter.resolve(snapshot);
      } else {
        this.waiters.push(waiter);
      }
    }
    if (onFirstSnapshot) onFirstSnapshot();
  }

  scanPrivacy(snapshot) {
    this.snapshotsScanned += 1;
    const leaks = [];
    if (snapshot.viewerRole !== this.role) leaks.push('viewerRole');
    if ('whispers' in snapshot) leaks.push('whispers-key');
    if ('forwardedHands' in snapshot) leaks.push('forwardedHands-key');
    if ('submissions' in snapshot) leaks.push('submissions-key');
    if ('mySubmission' in snapshot) leaks.push('mySubmission-key');
    const block = snapshot.activeBlock;
    if (block) {
      if ('teacherOnlyNotes' in block) leaks.push('teacherOnlyNotes-key');
      if (block.payload && 'speakerNotes' in block.payload) leaks.push('speakerNotes-key');
      if (block.type === 'quiz') {
        for (const question of block.payload?.questions ?? []) {
          if ('correctIndex' in question || 'correctIndexes' in question || 'acceptedAnswers' in question) {
            leaks.push('quiz-answer-key');
          }
        }
      }
    }
    for (const participant of snapshot.participants ?? []) {
      if (participant.displayName !== participant.anonAlias) leaks.push('displayName!=anonAlias');
      if (participant.handRaised) leaks.push('handRaised');
      if (participant.speakingAllowed) leaks.push('speakingAllowed');
      if (participant.speakingRequested) leaks.push('speakingRequested');
    }
    findLeaks(snapshot, 'snapshot', leaks, [...forbiddenNames]);
    if (leaks.length > 0) {
      this.privacyViolations.push(...[...new Set(leaks)]);
    }
  }

  send(command, timeoutMs = 15_000) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`${this.label} socket not open`));
    }
    const requestId = command.requestId || randomUUID();
    const message = { ...command, requestId };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`${this.label} ack timeout for ${command.type}`));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timer });
      this.socket.send(JSON.stringify(message));
    });
  }

  waitForSnapshot(predicate, timeoutMs = 15_000) {
    if (this.snapshot && predicate(this.snapshot)) return Promise.resolve(this.snapshot);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((item) => item !== waiter);
          reject(new Error(`${this.label} snapshot wait timeout`));
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  findSnapshotAtVersion(version, activeBlockId) {
    for (let index = this.snapshotHistory.length - 1; index >= 0; index -= 1) {
      const entry = this.snapshotHistory[index];
      if (entry.version >= version && entry.activeBlockId === activeBlockId) return entry;
    }
    return null;
  }

  async waitForBroadcast(version, activeBlockId, timeoutMs = 10_000) {
    const existing = this.findSnapshotAtVersion(version, activeBlockId);
    if (existing) return existing.at;
    const snapshot = await this.waitForSnapshot(
      (state) => state.version >= version && state.activeBlockId === activeBlockId,
      timeoutMs,
    );
    const entry =
      this.snapshotHistory.find((item) => item.version === snapshot.version) ??
      this.snapshotHistory[this.snapshotHistory.length - 1];
    return entry?.at ?? this.snapshotAt ?? performance.now();
  }

  terminate() {
    this.intentionalClose = true;
    if (this.socket) this.socket.terminate();
  }

  async reconnect(timeoutMs = 20_000) {
    this.intentionalClose = false;
    this.closed = false;
    this.pending.clear();
    this.waiters = [];
    return this.connect(timeoutMs);
  }

  close() {
    this.intentionalClose = true;
    try {
      this.socket?.close();
    } catch {
      // ignore
    }
  }
}

function makeElement(index, round) {
  return {
    id: `load-${index}`,
    type: 'freedraw',
    x: index * 12 + round,
    y: index * 8 + round,
    width: 80 + round,
    height: 48 + round,
    angle: 0,
    isDeleted: false,
    updated: Date.now(),
    version: round + 1,
  };
}

function activeElementCount(doc) {
  return [...doc.getMap('elements').values()].filter((element) => !element.isDeleted).length;
}

function waitForProviderSync(provider, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('whiteboard provider sync timeout')), timeoutMs);
    provider.on('synced', ({ state }) => {
      if (!state) return;
      clearTimeout(timer);
      resolve();
    });
    provider.on('authenticationFailed', ({ reason }) => {
      clearTimeout(timer);
      reject(new Error(`whiteboard auth failed: ${reason}`));
    });
  });
}

async function createWhiteboardClient(index, token, sessionId, documentName) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: `${WS_BASE_URL}/ws/whiteboard/${sessionId}`,
    WebSocketPolyfill: WebSocket,
    name: documentName,
    token,
    document,
    flushDelay: 50,
  });
  await waitForProviderSync(provider);
  return { index, document, provider };
}

function probeReplicaSession(wsBaseUrl, sessionId, wsToken, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(
      `${wsBaseUrl}/ws/sessions/${sessionId}?token=${encodeURIComponent(wsToken)}&session=${encodeURIComponent(sessionId)}`,
    );
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore
      }
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error('replica probe timeout')), timeoutMs);
    socket.on('message', (data) => {
      try {
        const message = JSON.parse(String(data));
        if (message.type === 'state.snapshot') finish();
      } catch {
        // ignore
      }
    });
    socket.on('error', (error) => finish(error instanceof Error ? error : new Error(String(error))));
    socket.on('close', (code) => finish(new Error(`replica probe closed: ${code}`)));
  });
}

async function main() {
  const startedAt = new Date();
  const startedPerf = performance.now();
  const stamp = `${Date.now()}`;
  const report = {
    test: 'm10-bridge-116',
    startedAt: startedAt.toISOString(),
    environment: {
      apiBaseUrl: API_BASE_URL,
      wsBaseUrl: WS_BASE_URL,
      realtimeReplicas: Number(process.env.REALTIME_REPLICAS || 2),
      realtimeHealthUrls: REALTIME_HEALTH_URLS,
      realtimeWsUrls: REALTIME_WS_URLS,
      nodeVersion: process.version,
      databaseHost: (() => {
        try {
          const url = new URL(DATABASE_URL);
          return `${url.hostname}:${url.port || '5432'}/${url.pathname.replace('/', '')}`;
        } catch {
          return 'unknown';
        }
      })(),
    },
    topology: {
      orgs: 3,
      teachers: 3,
      projectors: TOTAL_PROJECTORS,
      students: TOTAL_STUDENTS,
      observers: TOTAL_OBSERVERS,
      fieldCollectors: TOTAL_FIELDS,
      totalEndpoints: 3 + TOTAL_PROJECTORS + TOTAL_STUDENTS + TOTAL_OBSERVERS + TOTAL_FIELDS,
    },
    invariants: {},
    passed: false,
  };
  let db;
  let clients = [];
  let whiteboardClients = [];
  let leadToken = null;
  let sessionId = null;
  let fatalError = null;

  try {
    const leadReg = await registerOrg(stamp, 'lead', '林怡君');
    const tokenA = leadReg.token;
    const orgA = leadReg.user.orgId;
    leadToken = tokenA;
    const regB = await registerOrg(stamp, 'b', '陳志明');
    const regC = await registerOrg(stamp, 'c', '李小花');
    forbiddenNames.add('林怡君');
    forbiddenNames.add('陳志明');
    forbiddenNames.add('李小花');

    const course = await apiRequest('/api/v1/courses', {
      method: 'POST',
      token: tokenA,
      body: {
        name: `M10A 壓測課程 ${stamp}`,
        subject: '自然科學',
        gradeBand: '國中',
        academicTerm: '2026-1',
      },
    });
    const fieldTeachers = [];
    for (let index = 1; index <= TOTAL_FIELDS; index += 1) {
      const displayName = `外景教師${String(index).padStart(2, '0')}`;
      forbiddenNames.add(displayName);
      const email = `m10a-field-${stamp}-${index}@edu.tw`;
      const created = await apiRequest('/api/v1/admin/users', {
        method: 'POST',
        token: tokenA,
        body: { email, displayName, role: 'teacher', password: 'Teacher123!' },
      });
      await apiRequest(`/api/v1/courses/${course.id}/members`, {
        method: 'POST',
        token: tokenA,
        body: { userId: created.id, courseRole: 'co_teacher' },
      });
      const logged = await login(email, 'Teacher123!');
      fieldTeachers.push({ token: logged.token, displayName });
    }

    const blockIds = {
      presentationA: '0193f000-0000-7000-8000-0000000000d1',
      quiz: '0193f000-0000-7000-8000-0000000000d2',
      whiteboard: '0193f000-0000-7000-8000-0000000000d3',
      presentationB: '0193f000-0000-7000-8000-0000000000d4',
    };
    const lesson = await apiRequest('/api/v1/lessons', {
      method: 'POST',
      token: tokenA,
      body: {
        title: `M10A 三校聯網壓測 ${stamp}`,
        subject: '自然科學',
        gradeBand: '國中',
        visibility: 'public',
        contentLicense: 'cc_by',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: blockIds.presentationA,
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '三校開場',
              curriculumCodes: [],
              teacherOnlyNotes: TEACHER_ONLY_SECRET,
              payload: {
                slides: [{ title: '三校共學', markdown: '一起觀察水資源。' }],
                speakerNotes: SPEAKER_NOTE_SECRET,
              },
            },
            {
              id: blockIds.quiz,
              type: 'quiz',
              phase: 'in_class',
              order: 1,
              title: '水資源隨堂檢核',
              curriculumCodes: [],
              payload: {
                showResultAfterSubmit: false,
                questions: [
                  {
                    id: 'q1',
                    kind: 'single_choice',
                    prompt: '水在常壓幾度沸騰？',
                    options: ['50°C', '100°C'],
                    correctIndex: 1,
                  },
                  {
                    id: 'q2',
                    kind: 'short_text',
                    prompt: '寫下一個節水做法',
                    acceptedAnswers: ['關緊水龍頭'],
                  },
                ],
              },
            },
            {
              id: blockIds.whiteboard,
              type: 'whiteboard',
              phase: 'in_class',
              order: 2,
              title: '三校共筆白板',
              curriculumCodes: [],
              payload: { mode: 'class' },
            },
            {
              id: blockIds.presentationB,
              type: 'presentation',
              phase: 'in_class',
              order: 3,
              title: '跨校分享',
              curriculumCodes: [],
              payload: {
                slides: [{ title: '分享', markdown: '各校分享觀察。' }],
              },
            },
          ],
        },
      },
    });

    const replicaProbe = [];
    for (const wsUrl of REALTIME_WS_URLS) {
      const probeSession = await apiRequest('/api/v1/sessions', {
        method: 'POST',
        token: tokenA,
        body: { lessonId: lesson.id, startMode: 'live' },
      });
      try {
        await probeReplicaSession(wsUrl, probeSession.sessionId, probeSession.wsToken);
        replicaProbe.push({ url: wsUrl, ok: true });
      } catch (error) {
        replicaProbe.push({ url: wsUrl, ok: false, error: String(error) });
      }
      await apiRequest(`/api/v1/sessions/${probeSession.sessionId}/end`, {
        method: 'POST',
        token: tokenA,
        body: {},
      }).catch(() => undefined);
    }
    report.topology.replicaProbe = replicaProbe;
    report.topology.replicaProbePassed =
      REALTIME_WS_URLS.length === 0 || replicaProbe.every((item) => item.ok);

    const session = await apiRequest('/api/v1/sessions', {
      method: 'POST',
      token: tokenA,
      body: {
        lessonId: lesson.id,
        courseId: course.id,
        startMode: 'live',
        deliveryMode: 'online',
        auditPolicy: 'public',
      },
    });
    sessionId = session.sessionId;

    const invite = await apiRequest(`/api/v1/sessions/${sessionId}/bridge/invites`, {
      method: 'POST',
      token: tokenA,
      body: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 120 },
    });
    const inviteCode = invite.invite.inviteCode;
    const joinedB = await apiRequest('/api/v1/sessions/bridge/join', {
      method: 'POST',
      token: regB.token,
      body: { inviteCode, classLabel: '跨校B班' },
    });
    const joinedC = await apiRequest('/api/v1/sessions/bridge/join', {
      method: 'POST',
      token: regC.token,
      body: { inviteCode, classLabel: '跨校C班' },
    });
    const bridgeState = await apiRequest(`/api/v1/sessions/${sessionId}/bridge`, { token: tokenA });
    const originGroup = bridgeState.classGroups.find((group) => group.isOriginHost);
    if (!originGroup) throw new Error('origin class group missing');

    const projectors = [];
    for (let index = 0; index < TOTAL_PROJECTORS; index += 1) {
      const paired = await apiRequest('/api/v1/sessions/pair-projector', {
        method: 'POST',
        body: { pairingCode: session.pairingCode },
      });
      projectors.push(paired);
    }

    const observers = [];
    for (let index = 1; index <= TOTAL_OBSERVERS; index += 1) {
      const displayName = `旁聽者${String(index).padStart(2, '0')}`;
      const joined = await apiRequest(`/api/v1/sessions/${sessionId}/audit`, {
        method: 'POST',
        body: { displayName },
      });
      observers.push(joined);
    }

    const fieldNodes = [];
    for (const teacher of fieldTeachers) {
      const entered = await apiRequest(`/api/v1/sessions/${sessionId}/enter`, {
        method: 'POST',
        token: teacher.token,
        body: { as: 'field' },
      });
      fieldNodes.push(entered);
    }

    const students = [];
    const studentNames = [];
    for (let index = 1; index <= TOTAL_STUDENTS; index += 1) {
      const displayName = `壓測學生${String(index).padStart(2, '0')}`;
      studentNames.push(displayName);
      forbiddenNames.add(displayName);
      const joined = await apiRequest('/api/v1/sessions/join', {
        method: 'POST',
        body: { joinCode: session.joinCode, displayName, inPhysicalRoom: true },
      });
      const schoolIndex = index <= 30 ? 0 : index <= 60 ? 1 : 2;
      const classGroupId =
        schoolIndex === 0 ? originGroup.classGroupId : schoolIndex === 1 ? joinedB.classGroupId : joinedC.classGroupId;
      const memberOrgId = schoolIndex === 0 ? orgA : schoolIndex === 1 ? regB.user.orgId : regC.user.orgId;
      students.push({
        participantId: joined.participantId,
        wsToken: joined.wsToken,
        displayName,
        schoolIndex,
        classGroupId,
        memberOrgId,
      });
    }

    db = new PgClient({ connectionString: DATABASE_URL });
    await db.connect();
    const grouped = new Map();
    for (const student of students) {
      const key = `${student.classGroupId}|${student.memberOrgId}`;
      if (!grouped.has(key)) grouped.set(key, { classGroupId: student.classGroupId, memberOrgId: student.memberOrgId, ids: [] });
      grouped.get(key).ids.push(student.participantId);
    }
    for (const group of grouped.values()) {
      await db.query('BEGIN');
      await db.query("SELECT set_config('app.current_org_id', $1, true)", [orgA]);
      await db.query(
        'UPDATE session_participants SET class_group_id = $1, member_org_id = $2 WHERE id = ANY($3::uuid[])',
        [group.classGroupId, group.memberOrgId, group.ids],
      );
      await db.query('COMMIT');
    }
    const versionRow = await db.query('SELECT version() AS version');
    report.environment.postgresVersion = versionRow.rows[0]?.version ?? 'unknown';

    const allClients = [];
    let clientIndex = 0;
    const addClient = (role, label, wsToken) => {
      const client = new LoadClient({ role, label, wsToken, index: clientIndex });
      clientIndex += 1;
      client.setSessionId(sessionId);
      allClients.push(client);
      return client;
    };
    const leadClient = addClient('lead', 'lead', session.wsToken);
    const coB = addClient('co_teacher', 'coB', joinedB.wsToken);
    const coC = addClient('co_teacher', 'coC', joinedC.wsToken);
    const projectorClients = projectors.map((projector, index) =>
      addClient('projector', `projector-${index + 1}`, projector.wsToken),
    );
    const observerClients = observers.map((observer, index) =>
      addClient('observer', `observer-${index + 1}`, observer.wsToken),
    );
    fieldNodes.forEach((field, index) => {
      addClient('field', `field-${index + 1}`, field.wsToken);
    });
    const studentClients = students.map((student, index) =>
      addClient('student', `student-${index + 1}`, student.wsToken),
    );
    clients = allClients;

    const connectResults = await Promise.all(
      allClients.map(async (client) => {
        try {
          const result = await client.connect(20_000);
          return { ok: true, latencyMs: result.latencyMs };
        } catch (error) {
          return { ok: false, error: String(error) };
        }
      }),
    );
    const connectFailures = connectResults.filter((result) => !result.ok);
    report.topology.connectedEndpoints = allClients.length - connectFailures.length;
    report.topology.connectFailures = connectFailures.map((item) => item.error);
    if (connectFailures.length > 0) {
      throw new Error(`WS connect failures: ${JSON.stringify(connectFailures.slice(0, 3))}`);
    }
    await Promise.all(allClients.map((client) => client.waitForSnapshot(() => true, 10_000)));

    // a. control.goto_block 廣播延遲
    const gotoSequence = [
      blockIds.quiz,
      blockIds.whiteboard,
      blockIds.presentationB,
      blockIds.presentationA,
      blockIds.quiz,
      blockIds.presentationB,
    ];
    const gotoLatencies = [];
    let gotoLost = 0;
    for (let round = 0; round < GOTO_ROUNDS; round += 1) {
      const targetBlock = gotoSequence[round % gotoSequence.length];
      const sentAt = performance.now();
      const ack = await leadClient.send({
        type: 'control.goto_block',
        payload: { blockId: targetBlock, sentAtMs: Date.now() },
      });
      if (!ack.ok) throw new Error(`goto_block ack failed: ${JSON.stringify(ack)}`);
      const deliveries = await Promise.all(
        allClients.map(async (client) => {
          try {
            const receivedAt = await client.waitForBroadcast(ack.version, targetBlock, 10_000);
            gotoLatencies.push(receivedAt - sentAt);
            return true;
          } catch {
            gotoLost += 1;
            return false;
          }
        }),
      );
      if (deliveries.some((ok) => !ok)) {
        throw new Error(`goto_block round ${round} lost deliveries`);
      }
    }
    const gotoSummary = summary(gotoLatencies);
    report.invariants.gotoBlock = {
      rounds: GOTO_ROUNDS,
      endpointsPerRound: allClients.length,
      totalDeliveries: gotoLatencies.length,
      lost: gotoLost,
      budgetMs: GOTO_P95_BUDGET_MS,
      ...gotoSummary,
      passed: gotoLost === 0 && gotoSummary.p95Ms < GOTO_P95_BUDGET_MS,
    };

    // b. 30% 學生斷網 15 秒後同時重連＋作答冪等
    const shuffled = [...studentClients].sort(() => Math.random() - 0.5);
    const dropCount = Math.round(studentClients.length * DROP_RATIO);
    const droppedClients = shuffled.slice(0, dropCount);
    const dropStartedAt = performance.now();
    for (const client of droppedClients) client.terminate();
    const offlineStart = performance.now();
    await leadClient.send({ type: 'control.goto_block', payload: { blockId: blockIds.quiz } });
    await sleep(Math.max(0, DROP_DURATION_MS * 0.35 - (performance.now() - offlineStart)));
    await leadClient.send({ type: 'control.goto_block', payload: { blockId: blockIds.presentationB } });
    await sleep(Math.max(0, DROP_DURATION_MS * 0.7 - (performance.now() - offlineStart)));
    await leadClient.send({ type: 'control.goto_block', payload: { blockId: blockIds.quiz } });
    const remaining = DROP_DURATION_MS - (performance.now() - offlineStart);
    if (remaining > 0) await sleep(remaining);
    const offlineDurationMs = performance.now() - dropStartedAt;
    const reconnectResults = await Promise.all(
      droppedClients.map(async (client) => {
        try {
          const result = await client.reconnect(20_000);
          return { ok: true, latencyMs: result.latencyMs, client };
        } catch (error) {
          return { ok: false, error: String(error), client };
        }
      }),
    );
    const reconnectOk = reconnectResults.filter((item) => item.ok);
    const reconnectLatencies = reconnectOk.map((item) => item.latencyMs);
    const reconnectSuccessRate = droppedClients.length === 0 ? 1 : reconnectOk.length / droppedClients.length;

    const mutationIds = new Map();
    const submitAckResults = await Promise.all(
      droppedClients.map(async (client) => {
        const clientMutationId = randomUUID();
        mutationIds.set(client, clientMutationId);
        const ack = await client.send({
          type: 'student.submit_quiz',
          clientMutationId,
          payload: {
            blockId: blockIds.quiz,
            answers: { q1: 1, q2: '關緊水龍頭' },
          },
        });
        return { ok: ack.ok === true, ack, client };
      }),
    );
    const dedupAckResults = await Promise.all(
      droppedClients.map(async (client) => {
        const ack = await client.send({
          type: 'student.submit_quiz',
          clientMutationId: mutationIds.get(client),
          payload: {
            blockId: blockIds.quiz,
            answers: { q1: 1, q2: '關緊水龍頭' },
          },
        });
        return { ok: ack.ok === true && ack.deduplicated === true, ack, client };
      }),
    );
    const expectedSubmissionCount = droppedClients.length;
    let leadSnapshot = null;
    try {
      leadSnapshot = await leadClient.waitForSnapshot(
        (state) =>
          (state.submissions ?? []).filter((submission) => submission.blockId === blockIds.quiz).length >=
          expectedSubmissionCount,
        10_000,
      );
    } catch {
      leadSnapshot = leadClient.snapshot;
    }
    const quizSubmissions = (leadSnapshot?.submissions ?? []).filter(
      (submission) => submission.blockId === blockIds.quiz,
    );
    const uniqueParticipants = new Set(quizSubmissions.map((submission) => submission.participantId));
    const duplicateCount = quizSubmissions.length - uniqueParticipants.size;
    const lostSubmissions = expectedSubmissionCount - uniqueParticipants.size;
    const unexpectedCloses = clients.filter(
      (client) => !droppedClients.includes(client) && client.closed,
    ).length;
    const stillOpen = clients.filter((client) => client.socket && client.socket.readyState === WebSocket.OPEN).length;
    const healthChecks = [];
    for (const url of REALTIME_HEALTH_URLS) {
      try {
        const response = await fetch(`${url}/healthz`);
        healthChecks.push({ url, status: response.status, ok: response.ok });
      } catch (error) {
        healthChecks.push({ url, ok: false, error: String(error) });
      }
    }
    const crashCount =
      unexpectedCloses + (clients.length - stillOpen) + healthChecks.filter((item) => !item.ok).length;
    report.invariants.reconnect = {
      selectedStudents: droppedClients.length,
      dropRatio: DROP_RATIO,
      offlineDurationMs: Number(offlineDurationMs.toFixed(1)),
      reconnectSuccessCount: reconnectOk.length,
      reconnectSuccessRate: Number(reconnectSuccessRate.toFixed(4)),
      reconnectLatency: summary(reconnectLatencies),
      submissionsSent: submitAckResults.filter((item) => item.ok).length,
      submissionsDedupAcked: dedupAckResults.filter((item) => item.ok).length,
      expectedSubmissionCount,
      observedSubmissionCount: quizSubmissions.length,
      uniqueSubmissionParticipants: uniqueParticipants.size,
      duplicateCount,
      lostSubmissions,
      unexpectedCloses,
      stillOpen,
      serviceHealth: healthChecks,
      crashes: crashCount,
      passed:
        reconnectOk.length === droppedClients.length &&
        submitAckResults.every((item) => item.ok) &&
        dedupAckResults.every((item) => item.ok) &&
        duplicateCount === 0 &&
        lostSubmissions === 0 &&
        crashCount === 0,
    };

    // c. 隱私投影＋跨校雙師權限不變量
    const handoffAck = await leadClient.send({
      type: 'bridge.handoff_lead',
      payload: { classGroupId: joinedB.classGroupId },
    });
    const handoffBroadcastOk = await Promise.all(
      allClients.map((client) =>
        client
          .waitForSnapshot((state) => state.leadClassGroupId === joinedB.classGroupId, 10_000)
          .then(() => true)
          .catch(() => false),
      ),
    );
    const leadAWhileBLead = await leadClient.send({
      type: 'control.goto_block',
      payload: { blockId: blockIds.presentationA },
    });
    const bWhileBLead = await coB.send({
      type: 'control.goto_block',
      payload: { blockId: blockIds.presentationA },
    });
    await coB.waitForSnapshot((state) => state.activeBlockId === blockIds.presentationA, 10_000);
    const reclaimAck = await leadClient.send({ type: 'bridge.reclaim_lead', payload: {} });
    const reclaimBroadcastOk = await Promise.all(
      allClients.map((client) =>
        client
          .waitForSnapshot((state) => state.leadClassGroupId === originGroup.classGroupId, 10_000)
          .then(() => true)
          .catch(() => false),
      ),
    );
    const aWhileALead = await leadClient.send({
      type: 'control.goto_block',
      payload: { blockId: blockIds.presentationB },
    });
    const bWhileALead = await coB.send({
      type: 'control.goto_block',
      payload: { blockId: blockIds.presentationB },
    });
    await leadClient.waitForSnapshot((state) => state.activeBlockId === blockIds.presentationB, 10_000);

    const whisperAck = await leadClient.send({
      type: 'bridge.send_whisper',
      payload: { message: WHISPER_SECRET, isQuickAlert: false },
    });
    const teachersSeeWhisper = await Promise.all(
      [leadClient, coB, coC].map((client) =>
        client
          .waitForSnapshot(
            (state) => (state.whispers ?? []).some((whisper) => whisper.message === WHISPER_SECRET),
            10_000,
          )
          .then(() => true)
          .catch(() => false),
      ),
    );

    const anonOnAck = await leadClient.send({
      type: 'control.set_anonymous',
      payload: { anonymous: true },
    });
    const anonOnSeen = await Promise.all(
      [...projectorClients, ...observerClients].map((client) =>
        client
          .waitForSnapshot((state) => state.projectorAnonymous === true, 10_000)
          .then(() => true)
          .catch(() => false),
      ),
    );
    const anonOffAck = await leadClient.send({
      type: 'control.set_anonymous',
      payload: { anonymous: false },
    });
    const anonOffSeen = await Promise.all(
      [...projectorClients, ...observerClients].map((client) =>
        client
          .waitForSnapshot((state) => state.projectorAnonymous === false, 10_000)
          .then(() => true)
          .catch(() => false),
      ),
    );

    const handStudent = studentClients[0];
    const handParticipantId = students[0].participantId;
    const handAck = await handStudent.send({
      type: 'student.toggle_hand',
      payload: { raised: true },
    });
    const teacherSeesHand = await leadClient
      .waitForSnapshot(
        (state) => (state.participants ?? []).some((p) => p.participantId === handParticipantId && p.handRaised === true),
        10_000,
      )
      .then(() => true)
      .catch(() => false);
    await sleep(300);
    const privacyClients = [...projectorClients, ...observerClients];
    const privacyViolations = privacyClients.flatMap((client) =>
      client.privacyViolations.map((violation) => `${client.label}:${violation}`),
    );
    const snapshotsScanned = privacyClients.reduce((sum, client) => sum + client.snapshotsScanned, 0);
    const allParticipantsAnonAliasOnly = privacyClients.every((client) =>
      (client.snapshot?.participants ?? []).every((participant) => participant.displayName === participant.anonAlias),
    );
    const noWhispersInPrivateRoles = privacyClients.every(
      (client) => !('whispers' in (client.snapshot ?? {})),
    );
    const noSubmissionsInPrivateRoles = privacyClients.every(
      (client) => !('submissions' in (client.snapshot ?? {})),
    );
    report.invariants.privacy = {
      handoff: {
        handoffAckOk: handoffAck.ok === true,
        broadcastToAll: handoffBroadcastOk.every(Boolean),
        originLeadBlockedAfterHandoff: leadAWhileBLead.ok === false,
        crossSchoolLeadCanAdvance: bWhileBLead.ok === true,
        reclaimAckOk: reclaimAck.ok === true,
        reclaimBroadcastToAll: reclaimBroadcastOk.every(Boolean),
        originLeadCanAdvanceAfterReclaim: aWhileALead.ok === true,
        crossSchoolLeadBlockedAfterReclaim: bWhileALead.ok === false,
      },
      whisper: {
        ackOk: whisperAck.ok === true,
        visibleToTeachers: teachersSeeWhisper.every(Boolean),
        hiddenFromProjectorAndObserver: noWhispersInPrivateRoles,
      },
      anonymousToggle: {
        onAckOk: anonOnAck.ok === true,
        onSeenByAllProjectorAndObserver: anonOnSeen.every(Boolean),
        offAckOk: anonOffAck.ok === true,
        offSeenByAllProjectorAndObserver: anonOffSeen.every(Boolean),
      },
      handRaise: {
        ackOk: handAck.ok === true,
        visibleToTeacher: teacherSeesHand,
        hiddenFromProjectorAndObserver: privacyViolations.every((item) => !item.includes('handRaised')),
      },
      projectorAndObserver: {
        clients: privacyClients.length,
        snapshotsScanned,
        violations: [...new Set(privacyViolations)],
        violationCount: privacyViolations.length,
        allParticipantsAnonAliasOnly,
        noWhispers: noWhispersInPrivateRoles,
        noSubmissions: noSubmissionsInPrivateRoles,
      },
      passed:
        handoffAck.ok === true &&
        handoffBroadcastOk.every(Boolean) &&
        leadAWhileBLead.ok === false &&
        bWhileBLead.ok === true &&
        reclaimAck.ok === true &&
        reclaimBroadcastOk.every(Boolean) &&
        aWhileALead.ok === true &&
        bWhileALead.ok === false &&
        whisperAck.ok === true &&
        teachersSeeWhisper.every(Boolean) &&
        noWhispersInPrivateRoles &&
        anonOnAck.ok === true &&
        anonOnSeen.every(Boolean) &&
        anonOffAck.ok === true &&
        anonOffSeen.every(Boolean) &&
        handAck.ok === true &&
        teacherSeesHand &&
        privacyViolations.length === 0 &&
        allParticipantsAnonAliasOnly &&
        noSubmissionsInPrivateRoles,
    };

    // d. 白板 15 人 Yjs 並發同步
    const wbClients = studentClients.slice(0, WHITEBOARD_CLIENTS);
    const documentName = `wb:${sessionId}:${blockIds.whiteboard}:class:`;
    whiteboardClients = await Promise.all(
      wbClients.map((client, index) =>
        createWhiteboardClient(index, client.wsToken, sessionId, documentName),
      ),
    );
    const wbLatencies = [];
    let wbTimeouts = 0;
    for (let round = 0; round < WHITEBOARD_ROUNDS; round += 1) {
      const roundStartedAt = performance.now();
      const results = await Promise.all(
        whiteboardClients.map(async (client) => {
          try {
            const seen = new Promise((resolve, reject) => {
              const timer = setTimeout(() => reject(new Error('whiteboard round timeout')), 15_000);
              const check = () => {
                const elements = [...client.document.getMap('elements').values()];
                const active = elements.filter((element) => !element.isDeleted);
                if (active.length < WHITEBOARD_CLIENTS) return;
                const complete = active.every(
                  (element) => typeof element.version === 'number' && element.version >= round + 1,
                );
                if (!complete) return;
                clearTimeout(timer);
                client.document.getMap('elements').unobserve(check);
                resolve(performance.now() - roundStartedAt);
              };
              client.document.getMap('elements').observe(check);
              check();
            });
            client.document.transact(() => {
              client.document
                .getMap('elements')
                .set(`load-${client.index}`, makeElement(client.index, round));
            });
            return await seen;
          } catch {
            wbTimeouts += 1;
            return null;
          }
        }),
      );
      for (const latency of results) if (typeof latency === 'number') wbLatencies.push(latency);
      if (results.some((item) => item === null)) break;
    }
    const finalCounts = whiteboardClients.map((client) => activeElementCount(client.document));
    const elementsLost = finalCounts.filter((count) => count !== WHITEBOARD_CLIENTS).length;
    const wbSummary = summary(wbLatencies);
    report.invariants.whiteboard = {
      clients: WHITEBOARD_CLIENTS,
      rounds: WHITEBOARD_ROUNDS,
      samples: wbLatencies.length,
      timeouts: wbTimeouts,
      elementsExpectedPerClient: WHITEBOARD_CLIENTS,
      finalElementCounts: finalCounts,
      elementsLost,
      budgetMs: WHITEBOARD_P95_BUDGET_MS,
      ...wbSummary,
      passed: wbTimeouts === 0 && elementsLost === 0 && wbSummary.p95Ms < WHITEBOARD_P95_BUDGET_MS,
    };

    report.passed =
      Object.values(report.invariants).every((invariant) => invariant.passed) &&
      report.topology.replicaProbePassed !== false;
  } catch (error) {
    fatalError = error;
    report.fatalError = String(error?.stack || error);
  } finally {
    for (const client of whiteboardClients) {
      try {
        client.provider.destroy();
        client.document.destroy();
      } catch {
        // ignore
      }
    }
    for (const client of clients) client.close();
    await sleep(300);
    if (leadToken && sessionId) {
      await apiRequest(`/api/v1/sessions/${sessionId}/end`, {
        method: 'POST',
        token: leadToken,
        body: {},
      }).catch(() => undefined);
    }
    await db?.end().catch(() => undefined);
    report.durationMs = Number((performance.now() - startedPerf).toFixed(1));
    report.finishedAt = new Date().toISOString();
    if (fatalError) report.passed = false;
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({
      reportPath: REPORT_PATH,
      passed: report.passed,
      gotoBlock: report.invariants.gotoBlock,
      reconnect: report.invariants.reconnect,
      privacyPassed: report.invariants.privacy?.passed,
      whiteboard: report.invariants.whiteboard,
      fatalError: report.fatalError,
    }, null, 2));
  }
  process.exit(report.passed ? 0 : 1);
}

main().catch((error) => {
  console.error(String(error?.stack || error));
  process.exit(1);
});
