import express, { type Express } from 'express';
import type { Pool } from 'pg';
import { requireApiKey } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createBookingsRouter } from './routes/bookings';
import { createHealthRouter } from './routes/health';
import { createServicesRouter } from './routes/services';
import { createSlotsRouter } from './routes/slots';

export interface CreateAppOptions {
  pool: Pool;
  apiKey: string;
  now?: () => Date;
}

export function createApp(options: CreateAppOptions): Express {
  const { pool, apiKey, now = () => new Date() } = options;

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Public health check for hosting probes (no API key required)
  app.use(createHealthRouter());

  // Require API key for all clinic endpoints
  app.use(requireApiKey(apiKey));
  app.use('/services', createServicesRouter(pool));
  app.use('/slots', createSlotsRouter(pool, now));
  app.use('/bookings', createBookingsRouter(pool, now));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
