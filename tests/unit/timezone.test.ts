import { describe, expect, it } from 'vitest';
import {
  computeAvailableSlots,
  getClinicDayBounds,
  validateBookingSlot,
} from '../../src/services/clinicSchedule';
import { AppError } from '../../src/utils/errors';
import { formatClinicIso, parseClinicDate } from '../../src/utils/timezone';

describe('Asia/Kolkata timezone & clinic schedule', () => {
  // 2026-12-23T19:00:00Z == 2026-12-24T00:30:00+05:30 (already Dec 24 in IST!)
  const istMidnightRollover = new Date('2026-12-23T19:00:00Z');

  it('rejects dates that are already past in Asia/Kolkata even if UTC is on the previous day', () => {
    expect(() => parseClinicDate('2026-12-23', istMidnightRollover)).toThrowError(AppError);
    try {
      parseClinicDate('2026-12-23', istMidnightRollover);
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe('PAST_DATE_NOT_ALLOWED');
    }

    const validToday = parseClinicDate('2026-12-24', istMidnightRollover);
    expect(validToday.toISODate()).toBe('2026-12-24');
  });

  it('rejects malformed or nonexistent calendar dates', () => {
    const now = new Date('2026-12-23T10:00:00+05:30');
    expect(() => parseClinicDate('2026-2-24', now)).toThrowError(AppError);
    expect(() => parseClinicDate('2026-02-30', now)).toThrowError(AppError);
    expect(() => parseClinicDate('24-12-2026', now)).toThrowError(AppError);
  });

  it('generates 16 slots on Mon-Sat, filters past slots on today, and closes on Sunday', () => {
    // 2026-12-24 is Thursday
    const morningNow = new Date('2026-12-24T11:15:00+05:30');
    const thursday = getClinicDayBounds('2026-12-24', morningNow);
    expect(thursday.isOpen).toBe(true);
    expect(thursday.allSlotStarts).toHaveLength(16);

    const booked = [new Date('2026-12-24T14:00:00+05:30')];
    const free = computeAvailableSlots(thursday.allSlotStarts, booked, morningNow);

    // Morning slots left: 11:30, 12:00, 12:30 (3) + Afternoon (excluding 14:00): 7 => 10 slots
    expect(free).toHaveLength(10);
    expect(free[0]).toEqual({
      start: '2026-12-24T11:30:00+05:30',
      end: '2026-12-24T12:00:00+05:30',
      time: '11:30',
    });
    expect(free.some((s) => s.time === '14:00')).toBe(false);

    // 2026-12-27 is Sunday
    const sunday = getClinicDayBounds('2026-12-27', morningNow);
    expect(sunday.isOpen).toBe(false);
    expect(sunday.allSlotStarts).toHaveLength(0);
  });

  it('validates 30-minute clinic slot boundaries, lunch break, Sundays, and UTC inputs', () => {
    const now = new Date('2026-12-23T23:49:00+05:30');

    // Accepts ISO with +05:30
    const okIst = validateBookingSlot('2026-12-24T10:00:00+05:30', now);
    expect(okIst.slotStartIso).toBe('2026-12-24T10:00:00+05:30');
    expect(okIst.slotEndIso).toBe('2026-12-24T10:30:00+05:30');

    // Accepts UTC Z timestamp that maps to 10:00+05:30
    const okUtc = validateBookingSlot('2026-12-24T04:30:00Z', now);
    expect(okUtc.slotStartIso).toBe('2026-12-24T10:00:00+05:30');

    // Rejects non-30-min intervals, lunch break, after hours, Sundays, and past times
    expect(() => validateBookingSlot('2026-12-24T10:15:00+05:30', now)).toThrowError(AppError);
    expect(() => validateBookingSlot('2026-12-24T13:00:00+05:30', now)).toThrowError(AppError);
    expect(() => validateBookingSlot('2026-12-24T18:00:00+05:30', now)).toThrowError(AppError);
    expect(() => validateBookingSlot('2026-12-27T10:00:00+05:30', now)).toThrowError(AppError);
    expect(() => validateBookingSlot('2026-12-23T17:30:00+05:30', now)).toThrowError(AppError);
  });

  it('formats timestamps consistently in +05:30', () => {
    const utcDate = new Date('2026-12-24T03:30:00Z');
    expect(formatClinicIso(utcDate)).toBe('2026-12-24T09:00:00+05:30');
  });
});
