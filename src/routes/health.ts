import { Router } from 'express';
import { CLINIC_TIMEZONE } from '../config/env';

export function createHealthRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      timezone: CLINIC_TIMEZONE,
    });
  });

  return router;
}
