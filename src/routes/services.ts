import { Router } from 'express';
import type { Pool } from 'pg';
import { asyncHandler } from '../middleware/errorHandler';
import { listActiveServices } from '../services/bookingService';

export function createServicesRouter(pool: Pool): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const services = await listActiveServices(pool);
      res.status(200).json({ services });
    }),
  );

  return router;
}
