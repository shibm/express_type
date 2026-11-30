import { Context } from '@temporalio/activity';
import axios from 'axios';
import { env } from '../../../config/env';
import { SupplierHotelDto } from '../../suppliers/suppliers.types';
import { hotelsCacheRepository } from '../hotels.cache';
import { HotelOfferSnapshotModel } from '../hotels.model';
import { HotelOffer } from '../hotels.types';

const HTTP_TIMEOUT_MS = 5000;

async function fetchFromSupplierEndpoint(
  supplierPath: 'supplierA' | 'supplierB',
  city: string
): Promise<SupplierHotelDto[]> {
  const log = Context.current().log;
  const url = `${env.supplierBaseUrl}/${supplierPath}/hotels`;

  log.info('Fetching hotels from supplier', { supplier: supplierPath, city, url });

  try {
    const response = await axios.get<SupplierHotelDto[]>(url, {
      params: { city },
      timeout: HTTP_TIMEOUT_MS,
    });

    if (!Array.isArray(response.data)) {
      throw new Error(`Invalid response payload from ${supplierPath}: expected JSON array`);
    }

    log.info('Fetched hotels from supplier', {
      supplier: supplierPath,
      city,
      count: response.data.length,
    });

    return response.data;
  } catch (err) {
    const message = axios.isAxiosError(err)
      ? `${supplierPath} request failed (${err.response?.status ?? err.code ?? 'UNKNOWN'}): ${err.message}`
      : err instanceof Error
        ? err.message
        : `Unknown error calling ${supplierPath}`;

    log.error('Supplier fetch failed', { supplier: supplierPath, city, error: message });
    throw new Error(message);
  }
}

export async function fetchSupplierAHotels(city: string): Promise<SupplierHotelDto[]> {
  return fetchFromSupplierEndpoint('supplierA', city);
}

export async function fetchSupplierBHotels(city: string): Promise<SupplierHotelDto[]> {
  return fetchFromSupplierEndpoint('supplierB', city);
}

export async function cacheDeduplicatedOffers(city: string, offers: HotelOffer[]): Promise<void> {
  const log = Context.current().log;
  log.info('Caching deduplicated offers in Redis', { city, count: offers.length });
  await hotelsCacheRepository.saveCityOffers(city, offers);
}

export interface PersistOffersInput {
  city: string;
  offers: HotelOffer[];
  workflowId: string;
  suppliersSucceeded: string[];
  suppliersFailed: string[];
}

export async function persistDeduplicatedOffers(input: PersistOffersInput): Promise<void> {
  const log = Context.current().log;
  const normalizedCity = input.city.trim().toLowerCase();

  log.info('Persisting deduplicated offers snapshot to MongoDB', {
    city: normalizedCity,
    count: input.offers.length,
    workflowId: input.workflowId,
  });

  await HotelOfferSnapshotModel.findOneAndUpdate(
    { city: normalizedCity },
    {
      city: normalizedCity,
      offers: input.offers,
      workflowId: input.workflowId,
      suppliersSucceeded: input.suppliersSucceeded,
      suppliersFailed: input.suppliersFailed,
    },
    { upsert: true, new: true }
  ).exec();
}
