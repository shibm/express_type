import { describe, expect, it } from 'vitest';
import { deduplicateHotelOffers } from '../src/modules/hotels/hotels.dedupe';
import { SupplierHotelDto } from '../src/modules/suppliers/suppliers.types';

describe('deduplicateHotelOffers', () => {
  it('selects the cheaper offer for overlapping hotels and keeps unique ones', () => {
    const supplierA: SupplierHotelDto[] = [
      { hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 },
      { hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 },
      { hotelId: 'a3', name: 'Oberoi Residency', price: 7200, city: 'delhi', commissionPct: 15 },
    ];

    const supplierB: SupplierHotelDto[] = [
      { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 },
      { hotelId: 'b2', name: 'Radison', price: 6250, city: 'delhi', commissionPct: 14 },
      { hotelId: 'b3', name: 'ITC Maurya', price: 8400, city: 'delhi', commissionPct: 16 },
    ];

    const result = deduplicateHotelOffers(supplierA, supplierB);

    expect(result).toEqual([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
      { name: 'Oberoi Residency', price: 7200, supplier: 'Supplier A', commissionPct: 15 },
      { name: 'ITC Maurya', price: 8400, supplier: 'Supplier B', commissionPct: 16 },
    ]);
  });

  it('deduplicates case-insensitively and breaks price ties using higher commissionPct', () => {
    const supplierA: SupplierHotelDto[] = [
      { hotelId: 'a1', name: 'Holtin', price: 5500, city: 'delhi', commissionPct: 10 },
    ];
    const supplierB: SupplierHotelDto[] = [
      { hotelId: 'b1', name: '  holtin  ', price: 5500, city: 'delhi', commissionPct: 18 },
    ];

    const result = deduplicateHotelOffers(supplierA, supplierB);

    expect(result).toEqual([
      { name: 'holtin', price: 5500, supplier: 'Supplier B', commissionPct: 18 },
    ]);
  });

  it('returns empty array when both suppliers return no hotels', () => {
    expect(deduplicateHotelOffers([], [])).toEqual([]);
  });
});
