import mongoose, { Document, Schema } from 'mongoose';
import { SupplierKey } from './suppliers.types';

export interface ISupplierHotel extends Document {
  supplier: SupplierKey;
  hotelId: string;
  name: string;
  price: number;
  city: string;
  commissionPct: number;
  createdAt: Date;
  updatedAt: Date;
}

const supplierHotelSchema = new Schema<ISupplierHotel>(
  {
    supplier: {
      type: String,
      enum: ['supplierA', 'supplierB'],
      required: true,
      index: true,
    },
    hotelId: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    city: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    commissionPct: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

supplierHotelSchema.index({ supplier: 1, city: 1 });
supplierHotelSchema.index({ supplier: 1, hotelId: 1 }, { unique: true });

export const SupplierHotelModel = mongoose.model<ISupplierHotel>('SupplierHotel', supplierHotelSchema);
