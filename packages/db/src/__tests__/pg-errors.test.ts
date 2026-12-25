import { describe, expect, it } from 'vitest';
import { isUniqueViolation } from '../pg-errors.js';

describe('isUniqueViolation', () => {
  it('detects 23505 on the outer error', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
  });

  it('detects 23505 on DrizzleQueryError cause', () => {
    expect(isUniqueViolation({ cause: { code: '23505' } })).toBe(true);
  });

  it('detects 23505 on a deeper cause chain', () => {
    expect(isUniqueViolation({ cause: { cause: { code: '23505' } } })).toBe(true);
  });

  it('rejects other pg error codes', () => {
    expect(isUniqueViolation({ code: '23503' })).toBe(false);
    expect(isUniqueViolation({ cause: { code: '23502' } })).toBe(false);
  });

  it('rejects non-object values', () => {
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
    expect(isUniqueViolation(23505)).toBe(false);
  });

  it('terminates on cyclic cause chains', () => {
    const error: { cause?: unknown } = {};
    error.cause = error;
    expect(isUniqueViolation(error)).toBe(false);
  });
});
