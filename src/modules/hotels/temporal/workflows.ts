import { ApplicationFailure, log, proxyActivities, workflowInfo } from '@temporalio/workflow';
import { deduplicateHotelOffers } from '../hotels.dedupe';
import { HotelOffer } from '../hotels.types';
import type * as activities from './activities';

const {
  fetchSupplierAHotels,
  fetchSupplierBHotels,
  cacheDeduplicatedOffers,
  persistDeduplicatedOffers,
} = proxyActivities<typeof activities>({
  startToCloseTimeout: '10 seconds',
  retry: {
    initialInterval: '500ms',
    backoffCoefficient: 2,
    maximumInterval: '3s',
    maximumAttempts: 3,
  },
});

export async function hotelOfferOrchestrationWorkflow(city: string): Promise<HotelOffer[]> {
  const normalizedCity = city.trim().toLowerCase();
  const { workflowId } = workflowInfo();

  log.info('Starting hotelOfferOrchestrationWorkflow', { city: normalizedCity, workflowId });

  // Call Supplier A and Supplier B in parallel
  const [supplierAResult, supplierBResult] = await Promise.allSettled([
    fetchSupplierAHotels(normalizedCity),
    fetchSupplierBHotels(normalizedCity),
  ]);

  const suppliersSucceeded: string[] = [];
  const suppliersFailed: string[] = [];

  const supplierAHotels =
    supplierAResult.status === 'fulfilled'
      ? (suppliersSucceeded.push('Supplier A'), supplierAResult.value)
      : (suppliersFailed.push('Supplier A'),
        log.warn('Supplier A activity failed; continuing with partial results', {
          city: normalizedCity,
          reason: String(supplierAResult.reason),
        }),
        []);

  const supplierBHotels =
    supplierBResult.status === 'fulfilled'
      ? (suppliersSucceeded.push('Supplier B'), supplierBResult.value)
      : (suppliersFailed.push('Supplier B'),
        log.warn('Supplier B activity failed; continuing with partial results', {
          city: normalizedCity,
          reason: String(supplierBResult.reason),
        }),
        []);

  if (suppliersSucceeded.length === 0) {
    log.error('Both suppliers failed to return hotel offers', { city: normalizedCity });
    throw ApplicationFailure.nonRetryable(
      'All hotel suppliers are currently unavailable',
      'ALL_SUPPLIERS_UNAVAILABLE'
    );
  }

  const deduplicatedOffers = deduplicateHotelOffers(supplierAHotels, supplierBHotels);

  log.info('Deduplicated hotel offers', {
    city: normalizedCity,
    supplierACount: supplierAHotels.length,
    supplierBCount: supplierBHotels.length,
    deduplicatedCount: deduplicatedOffers.length,
  });

  // Save deduplicated offers in Redis (for price-range filtering) and MongoDB (persistence)
  await Promise.all([
    cacheDeduplicatedOffers(normalizedCity, deduplicatedOffers),
    persistDeduplicatedOffers({
      city: normalizedCity,
      offers: deduplicatedOffers,
      workflowId,
      suppliersSucceeded,
      suppliersFailed,
    }),
  ]);

  log.info('Completed hotelOfferOrchestrationWorkflow', {
    city: normalizedCity,
    workflowId,
    resultCount: deduplicatedOffers.length,
  });

  return deduplicatedOffers;
}
