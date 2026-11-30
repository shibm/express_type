import crypto from 'node:crypto';
import { WorkflowFailedError } from '@temporalio/client';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { ServiceUnavailableError } from '../../shared/errors/app-error';
import { getTemporalClient } from '../../shared/temporal/client';
import { hotelsCacheRepository } from './hotels.cache';
import { HotelOffer, PriceFilter } from './hotels.types';
import { hotelOfferOrchestrationWorkflow } from './temporal/workflows';

export class HotelsService {
  private async runOrchestrationWorkflow(city: string): Promise<HotelOffer[]> {
    const client = await getTemporalClient();
    const workflowId = `hotel-offers-${city}-${crypto.randomUUID()}`;

    logger.info({ city, workflowId, taskQueue: env.temporalTaskQueue }, 'Executing Temporal workflow');

    try {
      const result = await client.workflow.execute(hotelOfferOrchestrationWorkflow, {
        taskQueue: env.temporalTaskQueue,
        workflowId,
        args: [city],
      });
      return result;
    } catch (err) {
      if (err instanceof WorkflowFailedError) {
        logger.error({ err, city, workflowId }, 'Temporal hotel orchestration workflow failed');
        throw new ServiceUnavailableError('Hotel suppliers are currently unavailable');
      }
      throw err;
    }
  }

  async getHotelOffers(city: string, filter: PriceFilter = {}): Promise<HotelOffer[]> {
    const normalizedCity = city.trim().toLowerCase();
    const hasPriceFilter = filter.minPrice !== undefined || filter.maxPrice !== undefined;

    if (hasPriceFilter) {
      const isCached = await hotelsCacheRepository.hasCityCache(normalizedCity);
      if (!isCached) {
        logger.info(
          { city: normalizedCity },
          'Redis cache miss for price-filtered query; running Temporal workflow to populate cache'
        );
        await this.runOrchestrationWorkflow(normalizedCity);
      }

      return hotelsCacheRepository.filterCityOffersByPrice(normalizedCity, filter);
    }

    return this.runOrchestrationWorkflow(normalizedCity);
  }
}

export const hotelsService = new HotelsService();
