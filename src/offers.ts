export type Supplier = 'A' | 'B';
export type Offer = { name: string; price: number; commissionPct: number; supplier: string };
export type Search = { city: string; minPrice?: number; maxPrice?: number };

export function searchParams(query: Record<string, unknown>): Search | undefined {
  if (typeof query.city !== 'string') return;
  const city = query.city.trim().toLowerCase();
  if (!city || city.length > 100) return;
  const search: Search = { city };
  for (const key of ['minPrice', 'maxPrice'] as const) {
    const raw = query[key];
    if (raw === undefined) continue;
    if (typeof raw !== 'string' || !/^\d+(\.\d+)?$/.test(raw) || Number(raw) > Number.MAX_SAFE_INTEGER) return;
    search[key] = Number(raw);
  }
  if ((search.minPrice ?? 0) > (search.maxPrice ?? Infinity)) return;
  return search;
}

export function cheapest(offers: Offer[]) {
  const winners = new Map<string, Offer>();
  for (const offer of offers) {
    const key = offer.name.trim().toLowerCase();
    const current = winners.get(key);
    if (!current || offer.price < current.price) winners.set(key, offer);
  }
  return [...winners.values()];
}
