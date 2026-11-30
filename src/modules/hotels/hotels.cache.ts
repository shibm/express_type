import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { getRedisClient } from '../../shared/cache/redis';
import { HotelOffer, PriceFilter } from './hotels.types';

const ZSET_PREFIX = 'hotels:zset:';
const META_PREFIX = 'hotels:meta:';

/**
 * Stores deduplicated hotel offers in a Redis Sorted Set (ZSET) keyed by city,
 * using `price` as the sorted-set score so price-range filtering executes
 * natively inside Redis via ZRANGEBYSCORE.
 */
export class HotelsCacheRepository {
  private zsetKey(city: string): string {
    return `${ZSET_PREFIX}${city.trim().toLowerCase()}`;
  }

  private metaKey(city: string): string {
    return `${META_PREFIX}${city.trim().toLowerCase()}`;
  }

  async saveCityOffers(city: string, offers: HotelOffer[]): Promise<void> {
    const redis = getRedisClient();
    const zKey = this.zsetKey(city);
    const mKey = this.metaKey(city);
    const ttl = env.redisCacheTtlSeconds;

    const pipeline = redis.pipeline();
    pipeline.del(zKey);

    if (offers.length > 0) {
      const zaddArgs: (string | number)[] = [];
      for (const offer of offers) {
        zaddArgs.push(offer.price, JSON.stringify(offer));
      }
      pipeline.zadd(zKey, ...zaddArgs);
      pipeline.expire(zKey, ttl);
    }

    pipeline.set(
      mKey,
      JSON.stringify({ count: offers.length, cachedAt: new Date().toISOString() }),
      'EX',
      ttl
    );

    await pipeline.exec();
    logger.info({ city, count: offers.length, ttlSeconds: ttl }, 'Saved deduplicated hotel offers to Redis');
  }

  async hasCityCache(city: string): Promise<boolean> {
    const redis = getRedisClient();
    const exists = await redis.exists(this.metaKey(city));
    return exists === 1;
  }

  async filterCityOffersByPrice(city: string, filter: PriceFilter): Promise<HotelOffer[]> {
    const redis = getRedisClient();
    const zKey = this.zsetKey(city);

    const minScore = filter.minPrice !== undefined ? filter.minPrice : '-inf';
    const maxScore = filter.maxPrice !== undefined ? filter.maxPrice : '+inf';

    const members = await redis.zrangebyscore(zKey, minScore, maxScore);
    const offers: HotelOffer[] = members.map((raw) => JSON.parse(raw) as HotelOffer);

    logger.info(
      { city, minScore, maxScore, resultCount: offers.length },
      'Filtered hotel offers inside Redis using ZRANGEBYSCORE'
    );

    return offers;
  }
}

export const hotelsCacheRepository = new HotelsCacheRepository();
