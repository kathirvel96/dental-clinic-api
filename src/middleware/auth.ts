import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function requireApiKey(expectedApiKey: string) {
  const expectedDigest = sha256(expectedApiKey);

  return function apiKeyMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void {
    const provided = req.header('x-api-key');
    if (!provided || !provided.trim()) {
      return next(AppError.unauthorized('API key is required in the X-API-Key header.'));
    }

    const providedDigest = sha256(provided.trim());
    if (!crypto.timingSafeEqual(providedDigest, expectedDigest)) {
      return next(AppError.unauthorized('Invalid API key.'));
    }

    next();
  };
}
