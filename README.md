# greeting-app

Cross-platform MCP App with:
- multi-tool commerce flow: `list_products`, `add_to_cart`, `remove_from_cart`, `view_cart`, `checkout_cart`
- interactive React UI resource at `ui://products/index.html`
- resilient upstream API layer (retry/backoff + ETag + LRU cache)
- text fallback for hosts without MCP Apps UI support

## Production Readiness Features

- Exponential backoff retry for network/429/5xx failures
- ETag revalidation (`If-None-Match` / `304`) to reduce payload and rate-limit pressure
- In-memory LRU cache with TTL and stale-cache fallback on outages
- Bearer token auth support via server environment variable
- Explicit 401 handling with reauth hint in structured tool result
- UI skeleton loading states and keyboard-accessible carousel
- Host capability checks before tool calls
- Lazy-loaded product images
- Graceful offline/network failure messaging in the UI
- Multi-view UI pattern (`catalog` / `cart` / `checkout`) driven by tool `structuredContent.view`

## Scripts

- `npm run start` - run MCP server over stdio
- `npm run build` - build single-file UI + compile server
- `npm run check` - TypeScript checks
- `npm run test` - run unit tests (API + carousel)
- `npm run test:watch` - run tests in watch mode
- `npm run mock:api` - local mock products API server

## Endpoint + Auth Config

Set configuration with environment variables (defaults are used if omitted):

- `PRODUCTS_API_ENDPOINT` (default: `https://dummyjson.com/products`)
- `PRODUCTS_API_BEARER_TOKEN` (optional bearer token)
- `PRODUCTS_API_TIMEOUT_MS` (default: `8000`)
- `PRODUCTS_API_MAX_RETRIES` (default: `3`)
- `PRODUCTS_API_BASE_BACKOFF_MS` (default: `300`)
- `PRODUCTS_API_MAX_BACKOFF_MS` (default: `3000`)
- `PRODUCTS_API_CACHE_TTL_MS` (default: `30000`)
- `PRODUCTS_API_CACHE_MAX_ENTRIES` (default: `100`)

Code location:
- Endpoint/env parsing: `configs/endpoint.ts`

## Run Local (Real API)

```bash
npm install
npm run build
npm run start
```

Then point your MCP host at:

```bash
node /absolute/path/to/greeting-app/dist-server/server.js
```

or dev runtime:

```bash
npx tsx /absolute/path/to/greeting-app/server.ts
```

## Run Local (Mock API)

Terminal 1:
```bash
npm run mock:api
```

Terminal 2:
```bash
$env:PRODUCTS_API_ENDPOINT="http://localhost:5055/products"
npm run start
```

Optional auth simulation:
```bash
$env:MOCK_REQUIRE_AUTH="true"
$env:MOCK_BEARER_TOKEN="mock-token"
$env:PRODUCTS_API_BEARER_TOKEN="mock-token"
npm run mock:api
```

## Tests

```bash
npm run test
```

Coverage currently includes:
- API client: retry/backoff, ETag/304 cache path, 401 handling
- Carousel: skeleton rendering, keyboard navigation, lazy image attributes

## Recommended `_meta.ui.csp` Entries

For this app:
- `resourceDomains`: `["https://cdn.dummyjson.com"]` (thumbnails)
- `connectDomains`: `[new URL(PRODUCTS_API_ENDPOINT).origin]` (if UI ever needs direct API access)

Current server sets CSP metadata in resource registration.

## Host Notes

- UI-capable hosts render the carousel.
- Non-UI hosts still get plain text product output via tool `content`.
