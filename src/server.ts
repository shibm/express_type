import express from 'express';
import { randomUUID } from 'node:crypto';
import { Client, Connection } from '@temporalio/client';
import { NativeConnection, Worker } from '@temporalio/worker';
import { activities, redis, requestSupplier } from './activities';
import { searchParams } from './offers';
import { compareHotels } from './workflow';

const inventory = {
  A: [
    { hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 },
    { hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 },
    { hotelId: 'a3', name: 'Garden Inn', price: 4200, city: 'delhi', commissionPct: 9 }
  ],
  B: [
    { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 },
    { hotelId: 'b2', name: 'Radison', price: 6100, city: 'delhi', commissionPct: 15 },
    { hotelId: 'b3', name: 'Lake Palace', price: 7200, city: 'delhi', commissionPct: 11 }
  ]
};

async function main() {
  const taskQueue = process.env.TASK_QUEUE || 'hotel-offers';
  const address = process.env.TEMPORAL_ADDRESS || 'localhost:7233';
  const [connection, native] = await Promise.all([
    Connection.connect({ address }), NativeConnection.connect({ address }), redis.connect()
  ]);
  const client = new Client({ connection });
  const worker = await Worker.create({
    connection: native, taskQueue, activities, workflowsPath: require.resolve('./workflow')
  });
  const app = express();
  app.use(express.static('public'));
  app.get(['/api/hotels', '/supplierA/hotels', '/supplierB/hotels', '/health'], (req, res, next) => {
    res.vary('Accept');
    if (req.query.format !== 'json' && req.get('Accept')?.includes('text/html') && req.accepts(['html', 'json']) === 'html') {
      return res.sendFile('index.html', { root: 'public' });
    }
    next();
  });

  for (const id of ['A', 'B'] as const) {
    app.get('/supplier' + id + '/hotels', (req, res) => {
      if (process.env.DOWN_SUPPLIER === id) return res.sendStatus(503);
      const city = req.query.city;
      res.json(inventory[id].filter(row => city === undefined || row.city === String(city).trim().toLowerCase()));
    });
  }

  app.get('/health', async (_, res) => {
    const results = await Promise.allSettled([requestSupplier('A', 'delhi'), requestSupplier('B', 'delhi')]);
    const [supplierA, supplierB] = results.map(r => r.status === 'fulfilled' ? 'up' : 'down');
    res.status(supplierA === 'up' && supplierB === 'up' ? 200 : 503).json({ supplierA, supplierB });
  });

  app.get('/api/hotels', async (req, res) => {
    const search = searchParams(req.query);
    if (!search) return res.status(400).json({ error: 'Supply city and optional nonnegative prices with minPrice <= maxPrice' });
    try {
      const offers = await client.workflow.execute(compareHotels, {
        taskQueue, workflowId: randomUUID(), args: [search], workflowExecutionTimeout: '30s'
      });
      res.json(offers);
    } catch (error) {
      console.error('Comparison unavailable', error);
      res.status(503).json({ error: 'Hotel comparison unavailable' });
    }
  });

  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, process.env.HOST || '127.0.0.1', () => console.log('Listening on', port));
  await worker.run();
  server.close();
  await Promise.all([connection.close(), native.close(), redis.close()]);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
