import { describe, expect, it } from 'vitest';
import {
  BridgeClassGroupSchema,
  GroupWorkCardSchema,
  ProjectedWhisperSchema,
  WsClientCommandSchema,
} from '../index.js';

describe('M8.5-C classroom-bridge contracts', () => {
  it('parses bridge class group and group work cards', () => {
    const group = BridgeClassGroupSchema.parse({
      classGroupId: 'cg-1',
      memberOrgId: 'org-1',
      classLabel: '花蓮鳳林高中 一年忠班',
      scope: 'cross_school',
      isCurrentLead: false,
      isOriginHost: false,
      micActive: false,
      speakRequested: true,
      localPracticePaused: false,
      studentsLocked: false,
      connectedCount: 28,
    });
    expect(group.scope).toBe('cross_school');
    const card = GroupWorkCardSchema.parse({
      groupId: 'g-2',
      classGroupId: 'cg-1',
      displayLabel: '匿名小組 #H2',
      progressPct: 88,
      stuck: false,
      summary: '溪流礫石跌水溶氧變化',
      updatedAtMs: 1000,
    });
    expect(card.displayLabel).toContain('匿名小組');
    const whisper = ProjectedWhisperSchema.parse({
      whisperId: 'w-1',
      senderLabel: '陳志明老師',
      senderClassGroupId: 'cg-1',
      message: '第 4 組需要協助',
      isQuickAlert: true,
      createdAtMs: 1000,
    });
    expect(whisper.isQuickAlert).toBe(true);
  });

  it('parses bridge websocket commands with backward-compatible payloads', () => {
    const commands = [
      { type: 'bridge.handoff_lead', requestId: 'r1', payload: { classGroupId: 'cg-1' } },
      { type: 'bridge.reclaim_lead', requestId: 'r2', payload: {} },
      { type: 'bridge.grant_speak', requestId: 'r3', payload: { classGroupId: 'cg-1', allowed: true } },
      { type: 'bridge.request_speak', requestId: 'r4', payload: {} },
      { type: 'bridge.cancel_speak', requestId: 'r5', payload: {} },
      { type: 'bridge.emergency_interrupt', requestId: 'r6', payload: { classGroupId: 'cg-1', confirmed: true } },
      { type: 'bridge.toggle_local_practice', requestId: 'r7', payload: { classGroupId: 'cg-1', paused: true } },
      { type: 'bridge.set_class_lock', requestId: 'r8', payload: { lockedAll: true, locked: true } },
      { type: 'bridge.project_group_work', requestId: 'r9', payload: { groupId: 'g-1', classGroupId: 'cg-1', displayLabel: '匿名小組 #H2' } },
      { type: 'bridge.clear_group_projection', requestId: 'r10', payload: {} },
      { type: 'bridge.send_whisper', requestId: 'r11', payload: { message: '請先處理第 4 組' } },
      { type: 'bridge.forward_hand', requestId: 'r12', payload: { participantId: 'stu-1', action: 'forward' } },
    ];
    for (const command of commands) {
      expect(WsClientCommandSchema.parse(command).type).toBe(command.type);
    }
  });
});
