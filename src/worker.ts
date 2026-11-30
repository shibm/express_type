import { NativeConnection, Worker } from '@temporalio/worker';
import { env } from './config/env';
import { logger } from './config/logger';
import * as hotelActivities from './modules/hotels/temporal/activities';
import { connectRedis, disconnectRedis } from './shared/cache/redis';
import { connectMongo, disconnectMongo } from './shared/database/mongo';

async function waitForTemporalConnection(maxAttempts = 30, delayMs = 2000): Promise<NativeConnection> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const connection = await NativeConnection.connect({
        address: env.temporalAddress,
      });
      logger.info({ address: env.temporalAddress, attempt }, 'Temporal worker connected to server');
      return connection;
    } catch (err) {
      logger.warn(
        { attempt, maxAttempts, address: env.temporalAddress, err: err instanceof Error ? err.message : err },
        'Waiting for Temporal server to become ready...'
      );
      if (attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error('Failed to connect to Temporal server');
}

async function runWorker(): Promise<void> {
  await connectMongo();
  await connectRedis();

  const connection = await waitForTemporalConnection();

  const workflowsPath = require.resolve('./modules/hotels/temporal/workflows');

  const worker = await Worker.create({
    connection,
    namespace: env.temporalNamespace,
    taskQueue: env.temporalTaskQueue,
    workflowsPath,
    activities: hotelActivities,
  });

  logger.info(
    { namespace: env.temporalNamespace, taskQueue: env.temporalTaskQueue },
    'Temporal worker started and polling task queue'
  );

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down Temporal worker gracefully');
    worker.shutdown();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    await worker.run();
  } finally {
    await connection.close();
    await Promise.allSettled([disconnectRedis(), disconnectMongo()]);
    logger.info('Temporal worker stopped');
  }
}

runWorker().catch((err) => {
  logger.fatal({ err }, 'Temporal worker crashed');
  process.exit(1);
});
