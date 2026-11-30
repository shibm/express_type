import { SupplierHotelDto, SupplierKey } from './suppliers.types';

export interface SeedSupplierHotel extends SupplierHotelDto {
  supplier: SupplierKey;
}

export const SEED_SUPPLIER_HOTELS: SeedSupplierHotel[] = [
  // --- Delhi: Overlapping hotels (Holtin, Radison, Taj Palace) + Unique hotels ---
  // Supplier A
  { supplier: 'supplierA', hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 },
  { supplier: 'supplierA', hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 },
  { supplier: 'supplierA', hotelId: 'a3', name: 'Taj Palace', price: 9500, city: 'delhi', commissionPct: 12 },
  { supplier: 'supplierA', hotelId: 'a4', name: 'Oberoi Residency', price: 7200, city: 'delhi', commissionPct: 15 },
  { supplier: 'supplierA', hotelId: 'a5', name: 'Lemon Tree Premier', price: 4200, city: 'delhi', commissionPct: 11 },

  // Supplier B
  { supplier: 'supplierB', hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 },
  { supplier: 'supplierB', hotelId: 'b2', name: 'Radison', price: 6250, city: 'delhi', commissionPct: 14 },
  { supplier: 'supplierB', hotelId: 'b3', name: 'Taj Palace', price: 9100, city: 'delhi', commissionPct: 18 },
  { supplier: 'supplierB', hotelId: 'b4', name: 'ITC Maurya', price: 8400, city: 'delhi', commissionPct: 16 },
  { supplier: 'supplierB', hotelId: 'b5', name: 'Bloomrooms', price: 3500, city: 'delhi', commissionPct: 9 },

  // --- Mumbai: Overlapping + Unique ---
  { supplier: 'supplierA', hotelId: 'a6', name: 'Trident Nariman', price: 8800, city: 'mumbai', commissionPct: 14 },
  { supplier: 'supplierA', hotelId: 'a7', name: 'Grand Hyatt', price: 7600, city: 'mumbai', commissionPct: 12 },
  { supplier: 'supplierA', hotelId: 'a8', name: 'Marine Plaza', price: 5400, city: 'mumbai', commissionPct: 10 },

  { supplier: 'supplierB', hotelId: 'b6', name: 'Trident Nariman', price: 8200, city: 'mumbai', commissionPct: 17 },
  { supplier: 'supplierB', hotelId: 'b7', name: 'Grand Hyatt', price: 7900, city: 'mumbai', commissionPct: 15 },
  { supplier: 'supplierB', hotelId: 'b8', name: 'Sea Princess', price: 4800, city: 'mumbai', commissionPct: 13 },

  // --- Goa: Overlapping + Unique ---
  { supplier: 'supplierA', hotelId: 'a9', name: 'W Goa', price: 11200, city: 'goa', commissionPct: 15 },
  { supplier: 'supplierA', hotelId: 'a10', name: 'Alila Diwa', price: 6800, city: 'goa', commissionPct: 11 },

  { supplier: 'supplierB', hotelId: 'b9', name: 'W Goa', price: 10500, city: 'goa', commissionPct: 19 },
  { supplier: 'supplierB', hotelId: 'b10', name: 'Novotel Dona Sylvia', price: 5100, city: 'goa', commissionPct: 14 },
];
