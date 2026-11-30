import { logger } from '../../config/logger';
import { getRedisClient } from '../../shared/cache/redis';
import { ServiceUnavailableError } from '../../shared/errors/app-error';
import { SupplierHotelModel } from './suppliers.model';
import { SEED_SUPPLIER_HOTELS } from './suppliers.seed';
import { SupplierHotelDto, SupplierKey } from './suppliers.types';

const DOWN_KEY_PREFIX = 'supplier:down:';
const inMemoryDownState: Record<SupplierKey, boolean> = {
  supplierA: false,
  supplierB: false,
};

export class SuppliersService {
  async seedIfEmpty(): Promise<void> {
    const existingCount = await SupplierHotelModel.countDocuments();
    if (existingCount > 0) {
      logger.info({ count: existingCount }, 'Supplier hotels already seeded in MongoDB');
      return;
    }

    await SupplierHotelModel.insertMany(SEED_SUPPLIER_HOTELS, { ordered: false });
    logger.info({ count: SEED_SUPPLIER_HOTELS.length }, 'Seeded mock supplier hotels into MongoDB');
  }

  async isSupplierDown(supplier: SupplierKey): Promise<boolean> {
    try {
      const redis = getRedisClient();
      if (redis.status === 'ready') {
        const value = await redis.get(`${DOWN_KEY_PREFIX}${supplier}`);
        if (value !== null) {
          return value === '1';
        }
      }
    } catch (err) {
      logger.warn({ err, supplier }, 'Failed to read supplier status from Redis; using in-memory fallback');
    }
    return inMemoryDownState[supplier];
  }

  async setSupplierDown(supplier: SupplierKey, down: boolean): Promise<void> {
    inMemoryDownState[supplier] = down;
    try {
      const redis = getRedisClient();
      if (redis.status === 'ready') {
        if (down) {
          await redis.set(`${DOWN_KEY_PREFIX}${supplier}`, '1');
        } else {
          await redis.del(`${DOWN_KEY_PREFIX}${supplier}`);
        }
      }
    } catch (err) {
      logger.warn({ err, supplier }, 'Failed to persist supplier status in Redis');
    }
    logger.info({ supplier, down }, 'Updated simulated supplier availability');
  }

  async getHotelsBySupplier(supplier: SupplierKey, city?: string): Promise<SupplierHotelDto[]> {
    const down = await this.isSupplierDown(supplier);
    if (down) {
      throw new ServiceUnavailableError(`${supplier} is currently unavailable (simulated outage)`);
    }

    const query: Record<string, string> = { supplier };
    if (city && city.trim().length > 0) {
      query.city = city.trim().toLowerCase();
    }

    const docs = await SupplierHotelModel.find(query).lean().exec();

    return docs.map((doc) => ({
      hotelId: doc.hotelId,
      name: doc.name,
      price: doc.price,
      city: doc.city,
      commissionPct: doc.commissionPct,
    }));
  }
}

export const suppliersService = new SuppliersService();
