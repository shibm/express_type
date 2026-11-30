import Redis from 'ioredis';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

let redisClient: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    redisClient.on('connect', () => {
      logger.info({ url: env.redisUrl }, 'Connected to Redis');
    });

    redisClient.on('error', (err) => {
      logger.error({ err }, 'Redis client error');
    });
  }
  return redisClient;
}

export async function connectRedis(): Promise<void> {
  const client = getRedisClient();
  if (client.status === 'ready' || client.status === 'connecting') {
    return;
  }
  await client.connect();
}

export async function disconnectRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
    logger.info('Disconnected from Redis');
  }
}

export async function checkRedisHealth(): Promise<{ status: 'up' | 'down'; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    const client = getRedisClient();
    const pong = await client.ping();
    return {
      status: pong === 'PONG' ? 'up' : 'down',
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      status: 'down',
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Unknown Redis error',
    };
  }
}
