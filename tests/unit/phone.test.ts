import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/utils/errors';
import { normalizePhone, normalizedPhonesMatch } from '../../src/utils/phone';

describe('phone normalization and matching', () => {
  it('normalizes local Indian and formatted E.164 phone numbers consistently', () => {
    expect(normalizePhone('9876543210')).toBe('+919876543210');
    expect(normalizePhone('09876543210')).toBe('+919876543210');
    expect(normalizePhone('919876543210')).toBe('+919876543210');
    expect(normalizePhone('+91 98765-43210')).toBe('+919876543210');
    expect(normalizePhone('+1 (415) 555-2671')).toBe('+14155552671');
  });

  it('rejects invalid phone numbers', () => {
    expect(() => normalizePhone('')).toThrowError(AppError);
    expect(() => normalizePhone('12345')).toThrowError(AppError);
    expect(() => normalizePhone('abc-def-ghij')).toThrowError(AppError);
    expect(() => normalizePhone('+0123456789')).toThrowError(AppError);
  });

  it('compares normalized phone strings in constant time', () => {
    const a = normalizePhone('98765 43210');
    const b = normalizePhone('+919876543210');
    const c = normalizePhone('+919876543211');
    expect(normalizedPhonesMatch(a, b)).toBe(true);
    expect(normalizedPhonesMatch(a, c)).toBe(false);
  });
});
