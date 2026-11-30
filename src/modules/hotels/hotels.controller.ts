import { NextFunction, Request, Response } from 'express';
import { BadRequestError } from '../../shared/errors/app-error';
import { hotelsService } from './hotels.service';

function parseOptionalPrice(value: unknown, fieldName: string): number | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new BadRequestError(`Query parameter "${fieldName}" must be a valid number`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new BadRequestError(`Query parameter "${fieldName}" must be a non-negative number`);
  }
  return parsed;
}

export class HotelsController {
  getHotels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawCity = req.query.city;
      if (typeof rawCity !== 'string' || rawCity.trim().length === 0) {
        throw new BadRequestError('Query parameter "city" is required');
      }

      const minPrice = parseOptionalPrice(req.query.minPrice, 'minPrice');
      const maxPrice = parseOptionalPrice(req.query.maxPrice, 'maxPrice');

      if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
        throw new BadRequestError('"minPrice" cannot be greater than "maxPrice"');
      }

      const offers = await hotelsService.getHotelOffers(rawCity.trim().toLowerCase(), {
        minPrice,
        maxPrice,
      });

      res.json(offers);
    } catch (err) {
      next(err);
    }
  };
}

export const hotelsController = new HotelsController();
