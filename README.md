# Hotel Offer Orchestrator

A **Modular Monolith** Node.js (TypeScript) service built with **Express**, **Temporal.io**, **Redis**, **MongoDB**, and **Docker Compose** that aggregates overlapping hotel offers from two mock suppliers in parallel, deduplicates them by selecting the best price per hotel, persists results in MongoDB, and performs fast price-range filtering natively inside Redis.

---

## Architecture (Modular Monolith)

```text
src/
├── config/                    # Typed environment config & Pino structured logger
├── shared/                    # Shared infrastructure (MongoDB, Redis, Temporal client, errors, middleware)
├── modules/
│   ├── suppliers/             # Mock Supplier A & B module (MongoDB-backed inventory + outage simulation)
│   ├── hotels/                # Hotel offer orchestration module
│   │   ├── temporal/          # Temporal workflow (parallel fan-out + dedupe) & activities (HTTP, Redis, Mongo)
│   │   ├── hotels.dedupe.ts   # Pure deterministic deduplication logic
│   │   ├── hotels.cache.ts    # Redis Sorted Set (ZSET) cache & ZRANGEBYSCORE price filtering
│   │   ├── hotels.model.ts    # MongoDB persistence for deduplicated offer snapshots
│   │   ├── hotels.service.ts  # Orchestration & cache-aware query service
│   │   ├── hotels.controller.ts
│   │   └── hotels.routes.ts
│   └── health/                # /health endpoint probing Supplier A, Supplier B, MongoDB, Redis & Temporal
├── app.ts                     # Express application wiring all modules
├── server.ts                  # HTTP API entrypoint
└── worker.ts                  # Temporal Worker entrypoint
```

### How Orchestration & Redis Filtering Work

1. **`GET /api/hotels?city=delhi`**
   - Starts the Temporal workflow `hotelOfferOrchestrationWorkflow(city)`.
   - The workflow calls `GET /supplierA/hotels?city=delhi` and `GET /supplierB/hotels?city=delhi` **in parallel** via Temporal activities (with automatic retry & logging).
   - If one supplier is down, the workflow logs a warning and gracefully returns offers from the healthy supplier; if both are down, it fails with HTTP `503`.
   - Deduplicates hotels by normalized name, selecting the lower price (breaking ties by higher `commissionPct`).
   - Saves the deduplicated offers into **Redis** as a Sorted Set (`ZSET`) keyed by `hotels:zset:<city>` with `score = price`, and persists a snapshot in **MongoDB**.
2. **`GET /api/hotels?city=delhi&minPrice=5000&maxPrice=6000`**
   - Checks if `hotels:meta:<city>` exists in Redis. If it is a cache miss, it runs the Temporal workflow first to populate Redis.
   - Executes **`ZRANGEBYSCORE hotels:zset:<city> <minPrice> <maxPrice>`** directly inside Redis to return the filtered offers.

---

## Quick Start with Docker Compose

### Prerequisites
- Docker & Docker Compose v2

### 1. Start the full stack
```bash
docker compose up --build -d
```

This starts:
- **API Server**: `http://localhost:3000`
- **Temporal Worker**: background worker polling `hotel-offer-orchestrator` task queue
- **Temporal Server & Web UI**: gRPC on `localhost:7233`, Web UI at `http://localhost:8233`
- **Redis**: `localhost:6379`
- **MongoDB**: `localhost:27017` (auto-seeded with overlapping hotel data for `delhi`, `mumbai`, and `goa`)

### 2. Verify Health
```bash
curl http://localhost:3000/health
```

### 3. Query Deduplicated Hotels
```bash
# Run Temporal orchestration across Supplier A & Supplier B
curl "http://localhost:3000/api/hotels?city=delhi"

# Filter deduplicated hotels inside Redis by price range
curl "http://localhost:3000/api/hotels?city=delhi&minPrice=5000&maxPrice=6000"

# City with no results
curl "http://localhost:3000/api/hotels?city=atlantis"
```

### 4. Simulate a Supplier Outage
```bash
# Take Supplier B down
curl -X POST http://localhost:3000/suppliers/supplierB/status \
  -H "Content-Type: application/json" \
  -d '{"down": true}'

# Health reports status: "degraded" with supplierB: "down"
curl http://localhost:3000/health

# Orchestrator gracefully falls back to Supplier A
curl "http://localhost:3000/api/hotels?city=delhi"

# Restore Supplier B
curl -X POST http://localhost:3000/suppliers/supplierB/status \
  -H "Content-Type: application/json" \
  -d '{"down": false}'
```

### 5. Stop the stack
```bash
docker compose down -v
```

---

## Local Development (Without Dockerizing App)

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start infrastructure dependencies (MongoDB, Redis, Temporal):
   ```bash
   docker compose up -d mongodb redis temporal
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Run API and Temporal Worker in two terminals:
   ```bash
   npm run dev
   npm run dev:worker
   ```
5. Run unit tests & typecheck:
   ```bash
   npm run typecheck
   npm test
   ```

---

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/hotels?city=<city>` | Orchestrates parallel Supplier A & B fetches via Temporal, deduplicates, caches in Redis, persists to MongoDB, and returns best offers. |
| `GET` | `/api/hotels?city=<city>&minPrice=<min>&maxPrice=<max>` | Filters deduplicated offers inside Redis using `ZRANGEBYSCORE` (auto-warms cache via Temporal on miss). |
| `GET` | `/supplierA/hotels[?city=<city>]` | Mock Supplier A hotel inventory (backed by MongoDB). |
| `GET` | `/supplierB/hotels[?city=<city>]` | Mock Supplier B hotel inventory (backed by MongoDB). |
| `POST` | `/suppliers/:supplier/status` | Toggle simulated outage (`{"down": true \| false}`) for `supplierA` or `supplierB`. |
| `GET` | `/health` | Reports health and latency of Supplier A, Supplier B, MongoDB, Redis, and Temporal. |

### Sample Response (`GET /api/hotels?city=delhi&minPrice=5000&maxPrice=6000`)
```json
[
  {
    "name": "Holtin",
    "price": 5340,
    "supplier": "Supplier B",
    "commissionPct": 20
  },
  {
    "name": "Radison",
    "price": 5900,
    "supplier": "Supplier A",
    "commissionPct": 13
  }
]
```

---

## Postman Collection

Import [`postman/hotel-offer-orchestrator.postman_collection.json`](postman/hotel-offer-orchestrator.postman_collection.json) into Postman. It includes automated test assertions for:
- Health check (verifying both suppliers)
- Mock Supplier A & B endpoints
- Valid city with expected overlaps (`city=delhi`)
- Price range filtering in Redis (`minPrice=5000&maxPrice=6000`)
- City with no results (`city=atlantis`)
- End-to-end simulated Supplier B outage & recovery flow
