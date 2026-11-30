import pino from 'pino';
import { env } from './env';

export const logger = pino({
  level: env.logLevel,
  base: { service: 'hotel-offer-orchestrator' },
  transport:
    env.nodeEnv === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
});
