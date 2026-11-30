import { SupplierLabel } from '../suppliers/suppliers.types';

export interface HotelOffer {
  name: string;
  price: number;
  supplier: SupplierLabel;
  commissionPct: number;
}

export interface PriceFilter {
  minPrice?: number;
  maxPrice?: number;
}
