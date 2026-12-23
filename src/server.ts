import { createApp } from './app';
import { loadConfig } from './config/env';
import { createPool } from './db/pool';

async function start(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  const app = createApp({ pool, apiKey: config.apiKey });

  const server = app.listen(config.port, () => {
    console.log(
      `Dental clinic API listening on port ${config.port} (timezone: ${config.clinicTimezone})`,
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

start().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
