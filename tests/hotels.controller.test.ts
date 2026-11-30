import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { hotelsService } from '../src/modules/hotels/hotels.service';

describe('GET /api/hotels', () => {
  const app = createApp();

  it('returns 400 when city query parameter is missing', async () => {
    const res = await request(app).get('/api/hotels');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('BAD_REQUEST');
  });

  it('returns 400 when minPrice > maxPrice', async () => {
    const res = await request(app).get('/api/hotels?city=delhi&minPrice=7000&maxPrice=5000');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('BAD_REQUEST');
  });

  it('returns deduplicated offers matching expected response format', async () => {
    const spy = vi.spyOn(hotelsService, 'getHotelOffers').mockResolvedValueOnce([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
    ]);

    const res = await request(app).get('/api/hotels?city=delhi&minPrice=5000&maxPrice=6000');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
    ]);
    expect(spy).toHaveBeenCalledWith('delhi', { minPrice: 5000, maxPrice: 6000 });
  });
});
