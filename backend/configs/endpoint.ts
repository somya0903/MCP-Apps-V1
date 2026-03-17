const DEFAULT_ENDPOINT = "https://dummyjson.com/products";

function parseNumberEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const normalized = Math.floor(parsed);
  if (normalized < min || normalized > max) return fallback;
  return normalized;
}

export const endpointConfig = {
  productsApiEndpoint: process.env.PRODUCTS_API_ENDPOINT ?? DEFAULT_ENDPOINT,
  requestTimeoutMs: parseNumberEnv("PRODUCTS_API_TIMEOUT_MS", 8000, 1000, 60000),
  maxRetries: parseNumberEnv("PRODUCTS_API_MAX_RETRIES", 3, 0, 8),
  baseBackoffMs: parseNumberEnv("PRODUCTS_API_BASE_BACKOFF_MS", 300, 50, 10000),
  maxBackoffMs: parseNumberEnv("PRODUCTS_API_MAX_BACKOFF_MS", 3000, 100, 30000),
  cacheTtlMs: parseNumberEnv("PRODUCTS_API_CACHE_TTL_MS", 30000, 1000, 600000),
  cacheMaxEntries: parseNumberEnv("PRODUCTS_API_CACHE_MAX_ENTRIES", 100, 1, 500),
  bearerTokenEnvVar: "PRODUCTS_API_BEARER_TOKEN",
};

export function getProductsBearerToken(): string | undefined {
  const token = process.env[endpointConfig.bearerTokenEnvVar];
  return token && token.trim().length > 0 ? token.trim() : undefined;
}

