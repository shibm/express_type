import mongoose, { Document, Schema } from 'mongoose';
import { HotelOffer } from './hotels.types';

export interface IHotelOfferSnapshot extends Document {
  city: string;
  offers: HotelOffer[];
  workflowId: string;
  suppliersSucceeded: string[];
  suppliersFailed: string[];
  createdAt: Date;
  updatedAt: Date;
}

const hotelOfferSubSchema = new Schema<HotelOffer>(
  {
    name: { type: String, required: true },
    price: { type: Number, required: true },
    supplier: { type: String, enum: ['Supplier A', 'Supplier B'], required: true },
    commissionPct: { type: Number, required: true },
  },
  { _id: false }
);

const hotelOfferSnapshotSchema = new Schema<IHotelOfferSnapshot>(
  {
    city: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      unique: true,
      index: true,
    },
    offers: {
      type: [hotelOfferSubSchema],
      default: [],
    },
    workflowId: {
      type: String,
      required: true,
    },
    suppliersSucceeded: {
      type: [String],
      default: [],
    },
    suppliersFailed: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const HotelOfferSnapshotModel = mongoose.model<IHotelOfferSnapshot>(
  'HotelOfferSnapshot',
  hotelOfferSnapshotSchema
);
