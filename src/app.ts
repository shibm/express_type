import cors from 'cors';
import express, { Express } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { logger } from './config/logger';
import { healthRouter } from './modules/health/health.routes';
import { hotelsRouter } from './modules/hotels/hotels.routes';
import { suppliersRouter } from './modules/suppliers/suppliers.routes';
import { errorHandler, notFoundHandler } from './shared/middleware/error-handler';

export function createApp(): Express {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (req) => req.url === '/health',
      },
    })
  );

  // Modular Monolith domain routers
  app.use(healthRouter);
  app.use(suppliersRouter);
  app.use(hotelsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
