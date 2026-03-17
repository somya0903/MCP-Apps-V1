import { LruCache } from "../cache/lru-cache.js";
import type { Product, ProductsResponse } from "../../../shared/types.js";
import { computeBackoffDelay, sleep, type SleepFn } from "./backoff.js";
import { ApiClientError, UnauthorizedApiError } from "./errors.js";

type FetchLike = typeof fetch;

type CachedProducts = {
  etag?: string;
  fetchedAt: number;
  payload: ProductsResponse;
};

export type ProductsApiClientOptions = {
  endpoint: string;
  fetchImpl?: FetchLike;
  getBearerToken?: () => string | undefined;
  cacheTtlMs: number;
  cacheMaxEntries: number;
  requestTimeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  sleepFn?: SleepFn;
};

export type ProductsResult = {
  data: ProductsResponse;
  fromCache: boolean;
  stale: boolean;
};

export class ProductsApiClient {
  private readonly endpoint: string;
  private readonly fetchImpl: FetchLike;
  private readonly getBearerToken?: () => string | undefined;
  private readonly cacheTtlMs: number;
  private readonly requestTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly sleepFn: SleepFn;
  private readonly cache: LruCache<string, CachedProducts>;

  constructor(options: ProductsApiClientOptions) {
    this.endpoint = options.endpoint;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.getBearerToken = options.getBearerToken;
    this.cacheTtlMs = options.cacheTtlMs;
    this.requestTimeoutMs = options.requestTimeoutMs;
    this.maxRetries = options.maxRetries;
    this.baseBackoffMs = options.baseBackoffMs;
    this.maxBackoffMs = options.maxBackoffMs;
    this.sleepFn = options.sleepFn ?? sleep;
    this.cache = new LruCache<string, CachedProducts>(options.cacheMaxEntries);
  }

  async fetchProducts(limit: number): Promise<ProductsResult> {
    const url = new URL(this.endpoint);
    url.searchParams.set("limit", String(limit));
    const cacheKey = url.toString();
    const now = Date.now();
    const cached = this.cache.get(cacheKey);

    if (cached && now - cached.fetchedAt <= this.cacheTtlMs) {
      return { data: cached.payload, fromCache: true, stale: false };
    }

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const response = await this.performRequest(url, cached?.etag);
        if (response.status === 304 && cached) {
          const freshCache: CachedProducts = { ...cached, fetchedAt: Date.now() };
          this.cache.set(cacheKey, freshCache);
          return { data: freshCache.payload, fromCache: true, stale: false };
        }

        if (response.status === 401) {
          throw new UnauthorizedApiError();
        }

        if (!response.ok) {
          throw new ApiClientError(
            `Upstream API error (${response.status} ${response.statusText}).`,
            "http",
            { status: response.status },
          );
        }

        const parsed = (await response.json()) as Partial<ProductsResponse>;
        const payload = normalizeProductsResponse(parsed, limit);
        this.cache.set(cacheKey, {
          etag: response.headers.get("etag") ?? undefined,
          fetchedAt: Date.now(),
          payload,
        });

        return { data: payload, fromCache: false, stale: false };
      } catch (error) {
        const isLastAttempt = attempt >= this.maxRetries;
        const shouldRetry = isRetryableError(error);

        if (!isLastAttempt && shouldRetry) {
          const waitMs = computeBackoffDelay(attempt, this.baseBackoffMs, this.maxBackoffMs);
          await this.sleepFn(waitMs);
          continue;
        }

        if (cached) {
          return { data: cached.payload, fromCache: true, stale: true };
        }

        if (error instanceof ApiClientError) {
          throw error;
        }

        throw new ApiClientError("Network request failed.", "network", { cause: error });
      }
    }

    if (cached) {
      return { data: cached.payload, fromCache: true, stale: true };
    }
    throw new ApiClientError("Unreachable state while fetching products.", "network");
  }

  async fetchProductById(productId: number): Promise<Product> {
    const url = this.buildProductByIdUrl(productId);
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const response = await this.performRequest(url);
        if (response.status === 401) {
          throw new UnauthorizedApiError();
        }
        if (!response.ok) {
          throw new ApiClientError(
            `Upstream API error (${response.status} ${response.statusText}).`,
            "http",
            { status: response.status },
          );
        }

        const parsed = (await response.json()) as Partial<Product>;
        if (
          typeof parsed.id !== "number" ||
          typeof parsed.title !== "string" ||
          typeof parsed.price !== "number"
        ) {
          throw new ApiClientError("Invalid product response from API.", "invalid_response");
        }

        return {
          id: parsed.id,
          title: parsed.title,
          description: typeof parsed.description === "string" ? parsed.description : "",
          category: typeof parsed.category === "string" ? parsed.category : "unknown",
          price: parsed.price,
          rating: typeof parsed.rating === "number" ? parsed.rating : 0,
          stock: typeof parsed.stock === "number" ? parsed.stock : 0,
          thumbnail: typeof parsed.thumbnail === "string" ? parsed.thumbnail : undefined,
        };
      } catch (error) {
        const isLastAttempt = attempt >= this.maxRetries;
        const shouldRetry = isRetryableError(error);
        if (!isLastAttempt && shouldRetry) {
          const waitMs = computeBackoffDelay(attempt, this.baseBackoffMs, this.maxBackoffMs);
          await this.sleepFn(waitMs);
          continue;
        }
        if (error instanceof ApiClientError) throw error;
        throw new ApiClientError("Network request failed.", "network", { cause: error });
      }
    }

    throw new ApiClientError("Unreachable state while fetching product.", "network");
  }

  private async performRequest(url: URL, etag?: string): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const headers = new Headers({ Accept: "application/json" });
      if (etag) headers.set("If-None-Match", etag);

      const token = this.getBearerToken?.();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }

      return await this.fetchImpl(url, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      throw new ApiClientError("Network request failed.", "network", { cause: error });
    } finally {
      clearTimeout(timeout);
    }
  }

  private buildProductByIdUrl(productId: number): URL {
    const base = new URL(this.endpoint);
    base.search = "";
    if (!base.pathname.endsWith("/")) {
      base.pathname = `${base.pathname}/`;
    }
    return new URL(String(productId), base);
  }
}

function normalizeProductsResponse(payload: Partial<ProductsResponse>, fallbackLimit: number): ProductsResponse {
  const products = Array.isArray(payload.products) ? payload.products : [];
  return {
    products,
    total: typeof payload.total === "number" ? payload.total : products.length,
    skip: typeof payload.skip === "number" ? payload.skip : 0,
    limit: typeof payload.limit === "number" ? payload.limit : fallbackLimit,
  };
}

function isRetryableError(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) return false;
  if (error.code === "network") return true;
  if (error.code !== "http") return false;
  return error.status === 429 || (error.status !== undefined && error.status >= 500);
}
