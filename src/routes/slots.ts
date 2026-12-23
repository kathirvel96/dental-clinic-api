import { Router } from 'express';
import type { Pool } from 'pg';
import { CLINIC_TIMEZONE } from '../config/env';
import { asyncHandler } from '../middleware/errorHandler';
import { listBookedSlotStarts } from '../services/bookingService';
import {
  APPOINTMENT_DURATION_MINUTES,
  computeAvailableSlots,
  getClinicDayBounds,
} from '../services/clinicSchedule';
import { parseWithSchema, slotsQuerySchema } from '../utils/validation';

export function createSlotsRouter(pool: Pool, now: () => Date): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const { date } = parseWithSchema(slotsQuerySchema, req.query);
      const currentNow = now();
      const day = getClinicDayBounds(date, currentNow);
      const bookedStarts = day.isOpen
        ? await listBookedSlotStarts(pool, day.dayStart, day.dayEnd)
        : [];
      const slots = day.isOpen
        ? computeAvailableSlots(day.allSlotStarts, bookedStarts, currentNow)
        : [];

      res.status(200).json({
        date: day.date,
        timezone: CLINIC_TIMEZONE,
        slot_duration_minutes: APPOINTMENT_DURATION_MINUTES,
        is_open: day.isOpen,
        slots,
      });
    }),
  );

  return router;
}
