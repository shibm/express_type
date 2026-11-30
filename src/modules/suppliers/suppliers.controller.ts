import { NextFunction, Request, Response } from 'express';
import { BadRequestError } from '../../shared/errors/app-error';
import { suppliersService } from './suppliers.service';
import { SupplierKey } from './suppliers.types';

function extractCity(req: Request): string | undefined {
  const raw = req.query.city;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().toLowerCase();
  }
  return undefined;
}

export class SuppliersController {
  getSupplierAHotels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hotels = await suppliersService.getHotelsBySupplier('supplierA', extractCity(req));
      res.json(hotels);
    } catch (err) {
      next(err);
    }
  };

  getSupplierBHotels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hotels = await suppliersService.getHotelsBySupplier('supplierB', extractCity(req));
      res.json(hotels);
    } catch (err) {
      next(err);
    }
  };

  setSupplierStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supplier = req.params.supplier as SupplierKey;
      if (supplier !== 'supplierA' && supplier !== 'supplierB') {
        throw new BadRequestError('Invalid supplier. Expected "supplierA" or "supplierB".');
      }

      const { down } = req.body as { down?: unknown };
      if (typeof down !== 'boolean') {
        throw new BadRequestError('Request body must include boolean field "down".');
      }

      await suppliersService.setSupplierDown(supplier, down);
      res.json({
        supplier,
        status: down ? 'down' : 'up',
      });
    } catch (err) {
      next(err);
    }
  };
}

export const suppliersController = new SuppliersController();
