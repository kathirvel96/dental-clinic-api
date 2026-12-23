import { Router } from 'express';
import type { Pool } from 'pg';
import { asyncHandler } from '../middleware/errorHandler';
import { cancelBooking, createBooking } from '../services/bookingService';
import { AppError } from '../utils/errors';
import {
  bookingIdParamSchema,
  cancelBookingBodySchema,
  createBookingBodySchema,
  ensurePlainJsonBody,
  parseWithSchema,
} from '../utils/validation';

function extractIdempotencyKey(rawHeader: string | undefined): string | undefined {
  if (rawHeader === undefined) {
    return undefined;
  }
  const trimmed = rawHeader.trim();
  if (!trimmed || trimmed.length > 128) {
    throw AppError.badRequest(
      'VALIDATION_ERROR',
      'Header "Idempotency-Key" must be a non-empty string up to 128 characters.',
    );
  }
  return trimmed;
}

export function createBookingsRouter(pool: Pool, now: () => Date): Router {
  const router = Router();

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const body = ensurePlainJsonBody(req.body);
      const input = parseWithSchema(createBookingBodySchema, body);
      const idempotencyKey = extractIdempotencyKey(req.header('idempotency-key'));

      const result = await createBooking(pool, {
        ...input,
        idempotencyKey,
        now: now(),
      });

      if (result.replayed) {
        res.setHeader('Idempotent-Replay', 'true');
      }

      res.status(result.statusCode).json(result.body);
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      if (req.query.phone !== undefined) {
        throw AppError.badRequest(
          'VALIDATION_ERROR',
          'Phone number for cancellation must be sent in the JSON request body, not in the query string.',
        );
      }

      const bookingId = parseWithSchema(bookingIdParamSchema, req.params.id);
      const body = ensurePlainJsonBody(req.body);
      const { phone } = parseWithSchema(cancelBookingBodySchema, body);

      const result = await cancelBooking(pool, bookingId, phone);
      res.status(200).json({
        booking: result.booking,
        already_cancelled: result.alreadyCancelled,
      });
    }),
  );

  return router;
}
