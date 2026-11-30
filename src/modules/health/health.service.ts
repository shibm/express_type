import axios from 'axios';
import { env } from '../../config/env';
import { checkRedisHealth } from '../../shared/cache/redis';
import { checkMongoHealth } from '../../shared/database/mongo';
import { checkTemporalHealth } from '../../shared/temporal/client';

export interface ComponentHealth {
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}

export interface HealthReport {
  status: 'ok' | 'degraded' | 'down';
  timestamp: string;
  suppliers: {
    supplierA: ComponentHealth;
    supplierB: ComponentHealth;
  };
  dependencies: {
    mongodb: ComponentHealth;
    redis: ComponentHealth;
    temporal: ComponentHealth;
  };
}

async function probeSupplier(supplierPath: 'supplierA' | 'supplierB'): Promise<ComponentHealth> {
  const start = Date.now();
  const url = `${env.supplierBaseUrl}/${supplierPath}/hotels`;

  try {
    const response = await axios.get(url, { timeout: 3000 });
    return {
      status: response.status >= 200 && response.status < 300 ? 'up' : 'down',
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      status: 'down',
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : `Failed to reach ${supplierPath}`,
    };
  }
}

export class HealthService {
  async getHealth(): Promise<HealthReport> {
    const [supplierA, supplierB, mongodb, redis, temporal] = await Promise.all([
      probeSupplier('supplierA'),
      probeSupplier('supplierB'),
      checkMongoHealth(),
      checkRedisHealth(),
      checkTemporalHealth(),
    ]);

    const coreDown = mongodb.status === 'down' || redis.status === 'down' || temporal.status === 'down';
    const bothSuppliersDown = supplierA.status === 'down' && supplierB.status === 'down';
    const oneSupplierDown = supplierA.status === 'down' || supplierB.status === 'down';

    let status: HealthReport['status'] = 'ok';
    if (coreDown || bothSuppliersDown) {
      status = 'down';
    } else if (oneSupplierDown) {
      status = 'degraded';
    }

    return {
      status,
      timestamp: new Date().toISOString(),
      suppliers: {
        supplierA,
        supplierB,
      },
      dependencies: {
        mongodb,
        redis,
        temporal,
      },
    };
  }
}

export const healthService = new HealthService();
