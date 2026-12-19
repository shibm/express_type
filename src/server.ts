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
  app.get('/', (_req, res) => res.send(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hotel Offer Orchestrator</title>
<style>
  body { margin: 10vh auto; max-width: 36rem; padding: 0 1.5rem; font: 17px/1.6 system-ui; color: #173345; background: #f6faf9 }
  h1 { line-height: 1.2 }
  a { display: block; color: #00665d; padding: .8rem 0; border-bottom: 1px solid #cbdedb }
</style>
<main>
  <h1>Hotel Offer Orchestrator</h1>
  <p>Compare the lowest prices from two suppliers. Each link opens a JSON response.</p>
  <a href="/api/hotels?city=delhi">All Delhi offers</a>
  <a href="/api/hotels?city=delhi&amp;minPrice=5340&amp;maxPrice=5900">Delhi offers from 5,340 to 5,900</a>
  <a href="/supplierA/hotels">Supplier A inventory</a>
  <a href="/supplierB/hotels">Supplier B inventory</a>
  <a href="/health">Supplier health</a>
</main>
</html>`));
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
