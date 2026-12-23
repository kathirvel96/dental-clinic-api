import { z } from 'zod';
import { AppError } from './errors';
import { normalizePhone } from './phone';

export const slotsQuerySchema = z.object({
  date: z
    .string({ required_error: 'Query parameter "date" is required.' })
    .trim()
    .min(1, 'Query parameter "date" is required.'),
});

export const bookingIdParamSchema = z
  .string({ required_error: 'Booking ID is required.' })
  .trim()
  .regex(/^[1-9]\d{0,15}$/, 'Booking ID must be a positive integer.');

export const createBookingBodySchema = z.object({
  name: z
    .string({ required_error: 'Field "name" is required.' })
    .trim()
    .min(2, 'Field "name" must be at least 2 characters.')
    .max(100, 'Field "name" must be at most 100 characters.'),
  phone: z
    .string({ required_error: 'Field "phone" is required.' })
    .trim()
    .min(1, 'Field "phone" is required.')
    .transform((value) => normalizePhone(value)),
  service: z
    .string({ required_error: 'Field "service" is required.' })
    .trim()
    .min(1, 'Field "service" is required.')
    .max(100, 'Field "service" must be at most 100 characters.'),
  slot: z
    .string({ required_error: 'Field "slot" is required.' })
    .trim()
    .min(1, 'Field "slot" is required.'),
});

export const cancelBookingBodySchema = z.object({
  phone: z
    .string({ required_error: 'Field "phone" is required in the JSON request body.' })
    .trim()
    .min(1, 'Field "phone" is required in the JSON request body.')
    .transform((value) => normalizePhone(value)),
});

export function parseWithSchema<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message,
    }));
    const firstMessage = details[0]?.message ?? 'Invalid request input.';
    throw AppError.badRequest('VALIDATION_ERROR', firstMessage, details);
  }
  return result.data;
}

export function ensurePlainJsonBody(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw AppError.badRequest(
      'VALIDATION_ERROR',
      'Request body must be a JSON object.',
    );
  }
  return body as Record<string, unknown>;
}
