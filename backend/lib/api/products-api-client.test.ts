import { describe, expect, it, vi } from "vitest";
import { ProductsApiClient } from "./products-api-client.js";
import { UnauthorizedApiError } from "./errors.js";

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...(headers ?? {}) },
  });
}

describe("ProductsApiClient", () => {
  it("retries with backoff on 500 and eventually succeeds", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ message: "fail" }, 500))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            products: [{ id: 1, title: "A", description: "D", category: "c", price: 1, rating: 4, stock: 3 }],
            total: 1,
            skip: 0,
            limit: 1,
          },
          200,
          { ETag: "W/test-etag" },
        ),
      );

    const waits: number[] = [];
    const client = new ProductsApiClient({
      endpoint: "https://example.test/products",
      fetchImpl,
      cacheTtlMs: 10,
      cacheMaxEntries: 10,
      requestTimeoutMs: 5000,
      maxRetries: 2,
      baseBackoffMs: 50,
      maxBackoffMs: 500,
      sleepFn: async (ms) => {
        waits.push(ms);
      },
    });

    const result = await client.fetchProducts(1);
    expect(result.data.products).toHaveLength(1);
    expect(result.fromCache).toBe(false);
    expect(waits.length).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("uses etag and returns cached data on 304", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            products: [{ id: 1, title: "A", description: "D", category: "c", price: 1, rating: 4, stock: 3 }],
            total: 1,
            skip: 0,
            limit: 1,
          },
          200,
          { ETag: "W/test-etag" },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    const client = new ProductsApiClient({
      endpoint: "https://example.test/products",
      fetchImpl,
      cacheTtlMs: 1,
      cacheMaxEntries: 10,
      requestTimeoutMs: 5000,
      maxRetries: 0,
      baseBackoffMs: 10,
      maxBackoffMs: 100,
    });

    const first = await client.fetchProducts(1);
    await new Promise((resolve) => setTimeout(resolve, 2));
    const second = await client.fetchProducts(1);

    expect(first.fromCache).toBe(false);
    expect(second.fromCache).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const secondCallHeaders = (fetchImpl.mock.calls[1][1]?.headers as Headers) ?? new Headers();
    expect(secondCallHeaders.get("If-None-Match")).toBe("W/test-etag");
  });

  it("throws UnauthorizedApiError on 401", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 401 }));
    const client = new ProductsApiClient({
      endpoint: "https://example.test/products",
      fetchImpl,
      cacheTtlMs: 1000,
      cacheMaxEntries: 5,
      requestTimeoutMs: 5000,
      maxRetries: 0,
      baseBackoffMs: 50,
      maxBackoffMs: 500,
    });

    await expect(client.fetchProducts(8)).rejects.toBeInstanceOf(UnauthorizedApiError);
  });
});
