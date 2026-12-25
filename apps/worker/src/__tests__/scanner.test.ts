import { describe, expect, it } from 'vitest';
import { parseClamAvResponse } from '../scanner.js';

describe('ClamAV response parsing', () => {
  it('accepts clean streams', () => {
    expect(parseClamAvResponse('stream: OK\0')).toEqual({
      clean: true,
      reason: null,
      scanner: 'clamav',
    });
  });

  it('rejects infected streams and keeps the signature', () => {
    expect(parseClamAvResponse('stream: Eicar-Test-Signature FOUND\0')).toEqual({
      clean: false,
      reason: 'Eicar-Test-Signature',
      scanner: 'clamav',
    });
  });
});
