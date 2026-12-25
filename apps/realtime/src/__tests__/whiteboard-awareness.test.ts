import { describe, expect, it } from 'vitest';
import { sanitizeAwarenessStates } from '../whiteboard-server.js';

describe('whiteboard awareness privacy', () => {
  it('replaces real names with anonAlias and drops arbitrary fields', () => {
    const states = new Map<number, Record<string, unknown>>([
      [
        1,
        {
          user: { name: '王小明', color: 'red' },
          email: 'ming@example.com',
          role: 'student',
          cursor: { x: 10, y: 20 },
        },
      ],
    ]);

    sanitizeAwarenessStates(states, 'S-01');

    expect(states.get(1)).toEqual({
      user: { name: 'S-01', color: 'red' },
      cursor: { x: 10, y: 20 },
    });
    expect(JSON.stringify(states.get(1))).not.toContain('王小明');
    expect(JSON.stringify(states.get(1))).not.toContain('ming@example.com');
  });
});
