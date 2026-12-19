# Hotel Offer Orchestrator

An Express API and Temporal worker compare two mock hotel inventories. Redis returns the lowest-priced offer for each hotel in ascending price order.

## Deploy locally

Install Docker with the Compose v2 plugin. Use a free port 3000 for the API and 8233 for the Temporal UI.

```sh
git clone https://github.com/shibm/hotel-offer-orchestrator.git
cd hotel-offer-orchestrator
docker compose up -d --build --wait
curl 'http://localhost:3000/api/hotels?city=delhi&minPrice=5340&maxPrice=5900'
```

Expected response

```json
[
  {"name":"Holtin","price":5340,"supplier":"Supplier B","commissionPct":20},
  {"name":"Radison","price":5900,"supplier":"Supplier A","commissionPct":13}
]
```

Inspect workflows at [Temporal UI](http://localhost:8233) or run `docker compose logs -f api`. Stop the deployment with `docker compose down`. Compose uses Temporal's in-memory development server. Workflow history disappears on restart. This deployment is intended for local evaluation.

## API

Open [Staywise](http://localhost:3000/) in a browser to compare rates, sort hotels, view supplier inventories and check service health. The routes below serve HTML when a browser requests it. Use the View JSON link, append `format=json` to the query, or send `Accept: application/json` for raw data. Prices are displayed in INR.

All routes use GET.

| Path | Result |
| --- | --- |
| `/api/hotels?city=delhi` | Garden Inn (4200), Holtin (5340), Radison (5900), Lake Palace (7200) |
| `/api/hotels?city=delhi&minPrice=6000` | Lake Palace only |
| `/api/hotels?city=atlantis` | HTTP 200 with an empty array |
| `/supplierA/hotels`, `/supplierB/hotels` | Raw inventory, optionally filtered by city |
| `/health` | HTTP 200 when both suppliers respond, otherwise 503 with individual up/down states |

City is required for comparison. The API ignores surrounding spaces and case. Only Delhi has mock inventory. Either price bound may be omitted. Bounds are inclusive, nonnegative decimal numbers. Invalid input or a minimum above the maximum returns HTTP 400.

## How a search works

1. Express starts a Temporal workflow with a 30-second execution timeout. Two activities call the supplier routes concurrently. Each HTTP request has a two-second timeout and each activity has up to three attempts. A failed comparison returns HTTP 503 to avoid presenting incomplete results.
2. The workflow groups names after trimming and lowercasing. It keeps each winning offer intact, including its commission. Supplier A wins price ties.
3. A Redis transaction replaces the sorted set at `offers:<workflow-run-id>`, scores every winner by price, sets a ten-minute expiry and runs `ZRANGEBYSCORE`. Each search gets an independent snapshot. Empty inventories return immediately because Redis cannot retain an empty sorted set.

The range 6000–6100 returns no hotels. Both offers in that range lost to cheaper offers before filtering.

## Tests

Import [the Postman collection](hotels.postman_collection.json) and run it with the default baseUrl. Alternatively, with Node.js 24 and the stack running, execute

```sh
npm ci
npm test
npx --yes newman@6 run hotels.postman_collection.json
```

To simulate an outage, start from a healthy Compose deployment and run

```sh
DOWN_SUPPLIER=B docker compose up -d --no-deps api
# Once the API has restarted, both requests should return 503.
curl -i http://localhost:3000/health
curl -i 'http://localhost:3000/api/hotels?city=delhi'
docker compose up -d --no-deps --wait api
```

## Run without Docker

Use Node.js 24, Redis 7.4 and the Temporal CLI. Start each process in a separate terminal.

```sh
redis-server --bind 127.0.0.1
# Second terminal
temporal server start-dev
# Third terminal, from the repository root
npm ci
npm run build
npm start
```

The app listens on 127.0.0.1 port 3000. Override PORT, REDIS_URL or TEMPORAL_ADDRESS to use other ports. Redis defaults to localhost port 6379 and Temporal to localhost port 7233. Use distinct TASK_QUEUE values if running multiple independent deployments on one Temporal namespace.
