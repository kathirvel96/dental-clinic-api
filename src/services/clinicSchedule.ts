import { DateTime } from 'luxon';
import { CLINIC_TIMEZONE } from '../config/env';
import { AppError } from '../utils/errors';
import { formatClinicIso, nowInClinic, parseClinicDate, parseSlotTimestamp } from '../utils/timezone';

export const APPOINTMENT_DURATION_MINUTES = 30;

// Monday (1) through Saturday (6); Sunday (7) is closed.
export const CLINIC_OPEN_WEEKDAYS = new Set([1, 2, 3, 4, 5, 6]);

// Clinic sessions in Asia/Kolkata local time (half-open intervals [startHour, endHour)).
export const CLINIC_SESSIONS: ReadonlyArray<{ startHour: number; endHour: number }> = [
  { startHour: 9, endHour: 13 },  // 09:00 .. 12:30
  { startHour: 14, endHour: 18 }, // 14:00 .. 17:30
];

export interface ClinicSlot {
  start: string;
  end: string;
  time: string;
}

export interface ValidatedSlotWindow {
  slotStart: Date;
  slotEnd: Date;
  slotStartIso: string;
  slotEndIso: string;
  date: string;
  time: string;
}

function isValidSlotStartInClinic(dt: DateTime): boolean {
  if (!CLINIC_OPEN_WEEKDAYS.has(dt.weekday)) {
    return false;
  }
  if (dt.second !== 0 || dt.millisecond !== 0) {
    return false;
  }
  if (dt.minute !== 0 && dt.minute !== 30) {
    return false;
  }
  return CLINIC_SESSIONS.some(
    (session) => dt.hour >= session.startHour && dt.hour < session.endHour,
  );
}

/**
 * Compute UTC Date bounds [dayStart, dayEnd) covering a single Asia/Kolkata calendar date.
 */
export function getClinicDayBounds(
  dateStr: string,
  now: Date = new Date(),
): {
  date: string;
  dayStart: Date;
  dayEnd: Date;
  isOpen: boolean;
  allSlotStarts: DateTime[];
} {
  const dayStartDt = parseClinicDate(dateStr, now);
  const dayEndDt = dayStartDt.plus({ days: 1 });
  const isOpen = CLINIC_OPEN_WEEKDAYS.has(dayStartDt.weekday);

  const allSlotStarts: DateTime[] = [];
  if (isOpen) {
    for (const session of CLINIC_SESSIONS) {
      for (let hour = session.startHour; hour < session.endHour; hour += 1) {
        for (const minute of [0, 30]) {
          allSlotStarts.push(dayStartDt.set({ hour, minute, second: 0, millisecond: 0 }));
        }
      }
    }
  }

  return {
    date: dateStr,
    dayStart: dayStartDt.toJSDate(),
    dayEnd: dayEndDt.toJSDate(),
    isOpen,
    allSlotStarts,
  };
}

/**
 * Return unbooked future 30-minute clinic slots for an Asia/Kolkata date.
 */
export function computeAvailableSlots(
  allSlotStarts: readonly DateTime[],
  bookedStartDates: readonly Date[],
  now: Date = new Date(),
): ClinicSlot[] {
  const clinicNow = nowInClinic(now);
  const bookedMillis = new Set(bookedStartDates.map((d) => d.getTime()));

  const freeSlots: ClinicSlot[] = [];
  for (const startDt of allSlotStarts) {
    if (startDt <= clinicNow) {
      continue;
    }
    if (bookedMillis.has(startDt.toMillis())) {
      continue;
    }
    const endDt = startDt.plus({ minutes: APPOINTMENT_DURATION_MINUTES });
    freeSlots.push({
      start: formatClinicIso(startDt.toJSDate()),
      end: formatClinicIso(endDt.toJSDate()),
      time: startDt.toFormat('HH:mm'),
    });
  }

  return freeSlots;
}

/**
 * Parse and validate a requested booking slot in Asia/Kolkata:
 * - Must be a valid ISO-8601 datetime
 * - Must not be on a past date or past time in Asia/Kolkata
 * - Must fall on a clinic working day (Mon-Sat) and exact 30-minute session slot
 */
export function validateBookingSlot(
  slotStr: string,
  now: Date = new Date(),
): ValidatedSlotWindow {
  const startDt = parseSlotTimestamp(slotStr);
  const clinicNow = nowInClinic(now);

  if (startDt < clinicNow.startOf('day')) {
    throw AppError.badRequest(
      'PAST_DATE_NOT_ALLOWED',
      `Slot date ${startDt.toISODate()} is in the past for clinic timezone ${CLINIC_TIMEZONE}.`,
    );
  }

  if (startDt <= clinicNow) {
    throw AppError.badRequest(
      'PAST_SLOT_NOT_ALLOWED',
      `Slot ${formatClinicIso(startDt.toJSDate())} is in the past for clinic timezone ${CLINIC_TIMEZONE}.`,
    );
  }

  if (!CLINIC_OPEN_WEEKDAYS.has(startDt.weekday)) {
    throw AppError.badRequest(
      'CLINIC_CLOSED',
      'The dental clinic is closed on Sundays (operating days: Monday to Saturday, Asia/Kolkata).',
    );
  }

  if (!isValidSlotStartInClinic(startDt)) {
    throw AppError.badRequest(
      'INVALID_SLOT_TIME',
      'Slot must start on a 30-minute boundary (:00 or :30) within clinic hours: 09:00-13:00 or 14:00-18:00 Asia/Kolkata.',
    );
  }

  const endDt = startDt.plus({ minutes: APPOINTMENT_DURATION_MINUTES });
  const slotStart = startDt.toJSDate();
  const slotEnd = endDt.toJSDate();

  return {
    slotStart,
    slotEnd,
    slotStartIso: formatClinicIso(slotStart),
    slotEndIso: formatClinicIso(slotEnd),
    date: startDt.toISODate()!,
    time: startDt.toFormat('HH:mm'),
  };
}
