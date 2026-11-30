export type SupplierKey = 'supplierA' | 'supplierB';
export type SupplierLabel = 'Supplier A' | 'Supplier B';

export interface SupplierHotelDto {
  hotelId: string;
  name: string;
  price: number;
  city: string;
  commissionPct: number;
}

export const SUPPLIER_LABELS: Record<SupplierKey, SupplierLabel> = {
  supplierA: 'Supplier A',
  supplierB: 'Supplier B',
};
