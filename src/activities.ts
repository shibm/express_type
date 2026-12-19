import { createClient } from 'redis';
import { log } from '@temporalio/activity';
import { Offer, Search, Supplier } from './offers';

export const redis = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true });
redis.on('error', error => console.error('Redis error', error.message));

export async function requestSupplier(id: Supplier, city: string): Promise<Offer[]> {
  const url = new URL('/supplier' + id + '/hotels', 'http://127.0.0.1:' + (process.env.PORT || 3000));
  url.searchParams.set('city', city);
  const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
  if (!response.ok) throw new Error('Supplier ' + id + ' HTTP ' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Invalid supplier response');
  return rows.map(({ name, price, commissionPct }) => {
    if (typeof name !== 'string' || !name.trim() || !Number.isFinite(price) || price < 0 || !Number.isFinite(commissionPct)) {
      throw new Error('Invalid supplier offer');
    }
    return { name, price, supplier: 'Supplier ' + id, commissionPct };
  });
}

export const activities = {
  async fetchHotels(id: Supplier, city: string) {
    log.info('Fetching offers', { supplier: id });
    return requestSupplier(id, city);
  },

  async storeAndFilter(runId: string, offers: Offer[], search: Search): Promise<Offer[]> {
    if (!offers.length) return [];
    // Each run owns its snapshot. Replace it atomically on retries.
    const key = 'offers:' + runId;
    const replies = await redis.multi()
      .del(key)
      .zAdd(key, offers.map(offer => ({ score: offer.price, value: JSON.stringify(offer) })))
      .expire(key, 600)
      .zRangeByScore(key, search.minPrice ?? '-inf', search.maxPrice ?? '+inf')
      .execTyped();
    return replies[3].map(row => JSON.parse(row));
  }
};
