import dotenv from 'dotenv';
import { z } from 'zod';

export const CLINIC_TIMEZONE = 'Asia/Kolkata';

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, 'Database URL is required')
  .refine(
    (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
    'Database URL must start with postgres:// or postgresql://',
  );

const runtimeEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: postgresUrlSchema,
  API_KEY: z.string().trim().min(1, 'API_KEY is required'),
});

export interface AppConfig {
  port: number;
  databaseUrl: string;
  apiKey: string;
  clinicTimezone: typeof CLINIC_TIMEZONE;
}

/**
 * Load and validate runtime configuration from process.env (populated from .env).
 */
export function loadConfig(envSource?: NodeJS.ProcessEnv): AppConfig {
  if (!envSource) {
    dotenv.config();
  }
  const source = envSource ?? process.env;
  const parsed = runtimeEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  return {
    port: parsed.data.PORT,
    databaseUrl: parsed.data.DATABASE_URL,
    apiKey: parsed.data.API_KEY,
    clinicTimezone: CLINIC_TIMEZONE,
  };
}

/**
 * Load and validate only DATABASE_URL (used by CLI scripts like migrate/seed).
 */
export function loadDatabaseUrl(envSource?: NodeJS.ProcessEnv): string {
  if (!envSource) {
    dotenv.config();
  }
  const source = envSource ?? process.env;
  const parsed = z.object({ DATABASE_URL: postgresUrlSchema }).safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid database configuration: ${issues}`);
  }
  return parsed.data.DATABASE_URL;
}
