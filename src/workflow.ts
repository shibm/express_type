import { log, proxyActivities, workflowInfo } from '@temporalio/workflow';
import type { activities } from './activities';
import { cheapest, Search } from './offers';

const { fetchHotels, storeAndFilter } = proxyActivities<typeof activities>({
  startToCloseTimeout: '4s',
  retry: { maximumAttempts: 3, initialInterval: '500ms' }
});

export async function compareHotels(search: Search) {
  try {
    const [a, b] = await Promise.all([
      fetchHotels('A', search.city),
      fetchHotels('B', search.city)
    ]);
    const winners = cheapest([...a, ...b]);
    log.info('Compared offers', { count: winners.length });
    return await storeAndFilter(workflowInfo().runId, winners, search);
  } catch (error) {
    log.error('Hotel comparison failed', { error: String(error) });
    throw error;
  }
}
