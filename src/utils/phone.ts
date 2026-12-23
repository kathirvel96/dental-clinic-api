import crypto from 'node:crypto';
import { AppError } from './errors';

/**
 * Normalize phone numbers into canonical E.164 format.
 * 10-digit local Indian numbers (and 0-prefixed or 91-prefixed 12-digit numbers)
 * normalize to +91XXXXXXXXXX so formatting differences match reliably.
 */
export function normalizePhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    throw AppError.badRequest('INVALID_PHONE', 'Phone number is required.');
  }

  let normalized = cleaned;
  if (/^[1-9]\d{9}$/.test(cleaned)) {
    normalized = `+91${cleaned}`;
  } else if (/^0[1-9]\d{9}$/.test(cleaned)) {
    normalized = `+91${cleaned.slice(1)}`;
  } else if (/^91[1-9]\d{9}$/.test(cleaned)) {
    normalized = `+${cleaned}`;
  }

  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw AppError.badRequest(
      'INVALID_PHONE',
      'Phone number must be a valid 10-digit Indian number or E.164 number (e.g. +919876543210).',
    );
  }

  return normalized;
}

/**
 * Constant-time comparison of two already-normalized phone strings.
 */
export function normalizedPhonesMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
