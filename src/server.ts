import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { suppliersService } from './modules/suppliers/suppliers.service';
import { connectRedis, disconnectRedis } from './shared/cache/redis';
import { connectMongo, disconnectMongo } from './shared/database/mongo';
import { closeTemporalClient } from './shared/temporal/client';

async function bootstrap(): Promise<void> {
  await connectMongo();
  await connectRedis();
  await suppliersService.seedIfEmpty();

  const app = createApp();
  const server = http.createServer(app);

  server.listen(env.port, () => {
    logger.info({ port: env.port, env: env.nodeEnv }, 'Hotel Offer Orchestrator API listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down API server gracefully');
    server.close(async () => {
      await Promise.allSettled([closeTemporalClient(), disconnectRedis(), disconnectMongo()]);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start API server');
  process.exit(1);
});
