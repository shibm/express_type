import { Client, Connection } from '@temporalio/client';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

let temporalClient: Client | null = null;
let temporalConnection: Connection | null = null;

export async function getTemporalClient(): Promise<Client> {
  if (temporalClient) {
    return temporalClient;
  }

  temporalConnection = await Connection.connect({
    address: env.temporalAddress,
  });

  temporalClient = new Client({
    connection: temporalConnection,
    namespace: env.temporalNamespace,
  });

  logger.info(
    { address: env.temporalAddress, namespace: env.temporalNamespace },
    'Connected to Temporal server'
  );

  return temporalClient;
}

export async function closeTemporalClient(): Promise<void> {
  if (temporalConnection) {
    await temporalConnection.close();
    temporalConnection = null;
    temporalClient = null;
    logger.info('Disconnected from Temporal server');
  }
}

export async function checkTemporalHealth(): Promise<{ status: 'up' | 'down'; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    const client = await getTemporalClient();
    await client.workflowService.getSystemInfo({});
    return { status: 'up', latencyMs: Date.now() - start };
  } catch (err) {
    return {
      status: 'down',
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Unknown Temporal error',
    };
  }
}
