import { SupplierHotelDto } from '../suppliers/suppliers.types';
import { HotelOffer } from './hotels.types';

/**
 * Pure deterministic deduplication function safe to execute inside Temporal workflows.
 *
 * Rules:
 * - Deduplicates hotels by normalized (trimmed, lowercase) name.
 * - When a hotel appears in both suppliers, picks the offer with the lower price.
 * - Tie-breaker on identical price: higher commissionPct, then existing (Supplier A).
 * - Returns offers sorted ascending by price, then alphabetically by name.
 */
export function deduplicateHotelOffers(
  supplierAHotels: SupplierHotelDto[],
  supplierBHotels: SupplierHotelDto[]
): HotelOffer[] {
  const bestByName = new Map<string, HotelOffer>();

  const consider = (hotel: SupplierHotelDto, supplier: 'Supplier A' | 'Supplier B'): void => {
    const key = hotel.name.trim().toLowerCase();
    const candidate: HotelOffer = {
      name: hotel.name.trim(),
      price: hotel.price,
      supplier,
      commissionPct: hotel.commissionPct,
    };

    const existing = bestByName.get(key);
    if (!existing) {
      bestByName.set(key, candidate);
      return;
    }

    if (
      candidate.price < existing.price ||
      (candidate.price === existing.price && candidate.commissionPct > existing.commissionPct)
    ) {
      bestByName.set(key, candidate);
    }
  };

  for (const hotel of supplierAHotels) {
    consider(hotel, 'Supplier A');
  }

  for (const hotel of supplierBHotels) {
    consider(hotel, 'Supplier B');
  }

  return Array.from(bestByName.values()).sort((a, b) => {
    if (a.price !== b.price) return a.price - b.price;
    return a.name.localeCompare(b.name);
  });
}
