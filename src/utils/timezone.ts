import { DateTime } from 'luxon';
import { CLINIC_TIMEZONE } from '../config/env';
import { AppError } from './errors';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const SLOT_ISO_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/;

export function nowInClinic(now: Date = new Date()): DateTime {
  return DateTime.fromJSDate(now, { zone: CLINIC_TIMEZONE });
}

export function formatClinicIso(date: Date): string {
  const iso = DateTime.fromJSDate(date, { zone: CLINIC_TIMEZONE }).toISO({
    suppressMilliseconds: true,
  });
  if (!iso) {
    throw new Error('Failed to format timestamp in Asia/Kolkata');
  }
  return iso;
}

export function parseClinicDate(dateStr: string, now: Date = new Date()): DateTime {
  const trimmed = dateStr.trim();
  if (!DATE_ONLY_REGEX.test(trimmed)) {
    throw AppError.badRequest(
      'INVALID_DATE',
      'Query parameter "date" must be in YYYY-MM-DD format.',
    );
  }

  const parsed = DateTime.fromFormat(trimmed, 'yyyy-MM-dd', { zone: CLINIC_TIMEZONE });
  if (!parsed.isValid || parsed.toISODate() !== trimmed) {
    throw AppError.badRequest(
      'INVALID_DATE',
      'Query parameter "date" is not a valid calendar date.',
    );
  }

  const todayStart = nowInClinic(now).startOf('day');
  if (parsed < todayStart) {
    throw AppError.badRequest(
      'PAST_DATE_NOT_ALLOWED',
      `Date ${trimmed} is in the past for clinic timezone ${CLINIC_TIMEZONE}.`,
    );
  }

  return parsed;
}

export function parseSlotTimestamp(slotStr: string): DateTime {
  const trimmed = slotStr.trim();
  if (!SLOT_ISO_REGEX.test(trimmed)) {
    throw AppError.badRequest(
      'INVALID_SLOT',
      'Field "slot" must be an ISO-8601 datetime (e.g. 2026-12-24T10:00:00+05:30).',
    );
  }

  const parsed = DateTime.fromISO(trimmed, {
    zone: CLINIC_TIMEZONE,
    setZone: true,
  }).setZone(CLINIC_TIMEZONE);

  if (!parsed.isValid) {
    throw AppError.badRequest(
      'INVALID_SLOT',
      'Field "slot" is not a valid calendar date and time.',
    );
  }

  return parsed;
}
