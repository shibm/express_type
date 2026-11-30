import { NextFunction, Request, Response } from 'express';
import { healthService } from './health.service';

export class HealthController {
  getHealth = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const report = await healthService.getHealth();
      const httpStatus = report.status === 'down' ? 503 : 200;
      res.status(httpStatus).json(report);
    } catch (err) {
      next(err);
    }
  };
}

export const healthController = new HealthController();
