import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { endpointConfig, getProductsBearerToken } from "./configs/endpoint.js";
import { ApiClientError, UnauthorizedApiError } from "./lib/api/errors.js";
import { ProductsApiClient } from "./lib/api/products-api-client.js";
import type { AppView, CartItem, CartState, CheckoutReceipt } from "../shared/types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Dev: __dirname = .../greeting-app/backend  → go up 1 to project root
// Compiled: __dirname = .../greeting-app/dist-server/backend  → go up 2 to project root
const isCompiled = path.basename(path.dirname(__dirname)) === "dist-server";
const PROJECT_ROOT = isCompiled ? path.resolve(__dirname, "../..") : path.resolve(__dirname, "..");

const APP_NAME = "commerce-mcp";
const APP_VERSION = "1.3.0";
const PRODUCTS_UI_URI = "ui://products/index.html";

const productsApi = new ProductsApiClient({
  endpoint: endpointConfig.productsApiEndpoint,
  getBearerToken: getProductsBearerToken,
  cacheTtlMs: endpointConfig.cacheTtlMs,
  cacheMaxEntries: endpointConfig.cacheMaxEntries,
  requestTimeoutMs: endpointConfig.requestTimeoutMs,
  maxRetries: endpointConfig.maxRetries,
  baseBackoffMs: endpointConfig.baseBackoffMs,
  maxBackoffMs: endpointConfig.maxBackoffMs,
});

const cartItems = new Map<number, CartItem>();

type SearchProduct = {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  rating: number;
  stock: number;
  thumbnail?: string;
  tags?: string[];
};

function buildCartState(): CartState {
  const items = Array.from(cartItems.values());
  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = Number(items.reduce((sum, item) => sum + item.price * item.quantity, 0).toFixed(2));
  return { items, totalItems, subtotal };
}

function buildToolTextForCart(cart: CartState): string {
  if (cart.items.length === 0) return "Cart is empty.";
  const lines = cart.items.map(
    (item) => `- ${item.title} x${item.quantity} ($${item.price}) = $${(item.price * item.quantity).toFixed(2)}`,
  );
  lines.push(`Subtotal: $${cart.subtotal.toFixed(2)}`);
  return lines.join("\n");
}

function toolResult(content: string, view: AppView, extra?: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: content }],
    structuredContent: {
      view,
      cart: buildCartState(),
      ...extra,
    },
  };
}

function buildSearchEndpoint(baseEndpoint: string): URL {
  const base = new URL(baseEndpoint);
  if (!base.pathname.endsWith("/products")) {
    return new URL("/products/search", base.origin);
  }
  return new URL(`${base.origin}${base.pathname}/search`);
}

async function fetchSearchBaseData(q: string, category?: string): Promise<SearchProduct[]> {
  const headers = new Headers({ Accept: "application/json" });
  const bearer = getProductsBearerToken();
  if (bearer) headers.set("Authorization", `Bearer ${bearer}`);

  let url: URL;
  if (category && q.length === 0) {
    const base = new URL(endpointConfig.productsApiEndpoint);
    const categorySlug = encodeURIComponent(category);
    url = new URL(`${base.origin}/products/category/${categorySlug}?limit=200`);
  } else {
    url = buildSearchEndpoint(endpointConfig.productsApiEndpoint);
    url.searchParams.set("q", q);
    url.searchParams.set("limit", "200");
  }

  const response = await fetch(url, { method: "GET", headers });
  if (response.status === 401) throw new UnauthorizedApiError();
  if (!response.ok) {
    throw new ApiClientError(`Search request failed (${response.status} ${response.statusText}).`, "http", {
      status: response.status,
    });
  }
  const payload = (await response.json()) as { products?: SearchProduct[] };
  return Array.isArray(payload.products) ? payload.products : [];
}

function productMatchesKeyword(product: SearchProduct, keyword?: string): boolean {
  if (!keyword) return true;
  const needle = keyword.toLowerCase().trim();
  if (needle.length === 0) return true;
  const haystack = [
    product.title,
    product.description,
    product.category,
    ...(Array.isArray(product.tags) ? product.tags : []),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

const server = new McpServer({ name: APP_NAME, version: APP_VERSION });

registerAppTool(
  server,
  "list_products",
  {
    title: "List Products",
    description: "Fetch products for browsing before adding to cart.",
    inputSchema: {
      limit: z.number().int().min(1).max(30).optional().describe("How many products to fetch (1-30)."),
    },
    _meta: { ui: { resourceUri: PRODUCTS_UI_URI } },
  },
  async ({ limit }) => {
    const requestedLimit = limit ?? 8;
    try {
      const result = await productsApi.fetchProducts(requestedLimit);
      const summary =
        result.data.products.length === 0
          ? "No products returned from API."
          : result.data.products.map((product) => `${product.id}. ${product.title} ($${product.price})`).join("\n");
      return toolResult(summary, "catalog", {
        products: result.data.products,
        total: result.data.total,
        skip: result.data.skip,
        limit: result.data.limit,
        endpoint: endpointConfig.productsApiEndpoint,
        fromCache: result.fromCache,
        stale: result.stale,
      });
    } catch (error) {
      if (error instanceof UnauthorizedApiError) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: "API authorization failed (401). Refresh OAuth credentials." }],
          structuredContent: { view: "catalog", authRequired: true },
        };
      }
      const message = error instanceof ApiClientError ? error.message : "Unexpected error while fetching products.";
      return { isError: true, ...toolResult(message, "catalog") };
    }
  },
);

registerAppTool(
  server,
  "searchProducts",
  {
    title: "Search Products",
    description:
      "Search products using natural language query with optional filters, pagination and sort hints.",
    inputSchema: {
      q: z.string().min(1).describe("Natural language search query"),
      filters: z
        .object({
          color: z.string().optional(),
          size: z.string().optional(),
          minPrice: z.number().min(0).optional(),
          maxPrice: z.number().min(0).optional(),
          category: z.string().optional(),
        })
        .optional(),
      page: z.number().int().min(1).optional().describe("1-based page index"),
      pageSize: z.number().int().min(1).max(30).optional().describe("Items per page"),
      sortBy: z
        .enum(["relevance", "price_asc", "price_desc"])
        .optional()
        .describe("Sort preference"),
    },
    _meta: { ui: { resourceUri: PRODUCTS_UI_URI } },
  },
  async ({ q, filters, page, pageSize, sortBy }) => {
    const query = q.trim();
    const targetPage = page ?? 1;
    const targetPageSize = pageSize ?? 10;
    const sort = sortBy ?? "relevance";

    if ((filters?.minPrice ?? 0) > (filters?.maxPrice ?? Number.POSITIVE_INFINITY)) {
      return {
        isError: true,
        ...toolResult("Invalid filters: minPrice cannot be greater than maxPrice.", "catalog"),
      };
    }

    try {
      let results = await fetchSearchBaseData(query, filters?.category);

      results = results.filter((item) => {
        if (filters?.category && item.category.toLowerCase() !== filters.category.toLowerCase()) return false;
        if (typeof filters?.minPrice === "number" && item.price < filters.minPrice) return false;
        if (typeof filters?.maxPrice === "number" && item.price > filters.maxPrice) return false;
        if (!productMatchesKeyword(item, filters?.color)) return false;
        if (!productMatchesKeyword(item, filters?.size)) return false;
        return true;
      });

      if (sort === "price_asc") results.sort((a, b) => a.price - b.price);
      if (sort === "price_desc") results.sort((a, b) => b.price - a.price);

      const total = results.length;
      const start = (targetPage - 1) * targetPageSize;
      const paginated = results.slice(start, start + targetPageSize);
      const hasNextPage = start + targetPageSize < total;
      const hasPrevPage = targetPage > 1;

      const summary =
        paginated.length === 0
          ? `No matching products for "${query}".`
          : paginated.map((item) => `${item.id}. ${item.title} ($${item.price})`).join("\n");

      return toolResult(summary, "catalog", {
        products: paginated,
        query,
        total,
        page: targetPage,
        pageSize: targetPageSize,
        hasNextPage,
        hasPrevPage,
        filters: filters ?? {},
        sortBy: sort,
        uiHints: {
          suggestedView: "catalog",
          layout: "results",
          sortApplied: sort,
          pagination: { page: targetPage, pageSize: targetPageSize, hasNextPage, hasPrevPage },
        },
      });
    } catch (error) {
      if (error instanceof UnauthorizedApiError) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: "Search unauthorized (401). OAuth reauth required." }],
          structuredContent: {
            view: "catalog",
            authRequired: true,
            reauthHint: "Refresh bearer token in PRODUCTS_API_BEARER_TOKEN.",
          },
        };
      }

      const message = error instanceof ApiClientError ? error.message : "Search failed due to network error.";
      return { isError: true, ...toolResult(message, "catalog") };
    }
  },
);

server.registerTool(
  "add_to_cart",
  {
    title: "Add To Cart",
    description: "Add one or more units of a product to the cart by product id.",
    inputSchema: {
      productId: z.number().int().positive().describe("Product id"),
      quantity: z.number().int().min(1).max(20).optional().describe("Quantity to add"),
    },
  },
  async ({ productId, quantity }) => {
    const qty = quantity ?? 1;
    try {
      const product = await productsApi.fetchProductById(productId);
      const existing = cartItems.get(productId);
      const next: CartItem = existing
        ? { ...existing, quantity: existing.quantity + qty }
        : {
            productId: product.id,
            title: product.title,
            price: product.price,
            quantity: qty,
            thumbnail: product.thumbnail,
          };
      cartItems.set(productId, next);

      const cart = buildCartState();
      return toolResult(`Added ${qty} x ${product.title} to cart.\n${buildToolTextForCart(cart)}`, "cart");
    } catch (error) {
      if (error instanceof UnauthorizedApiError) {
        return {
          isError: true,
          ...toolResult("Authorization required before adding items.", "cart", { authRequired: true }),
        };
      }
      const message = error instanceof ApiClientError ? error.message : "Failed to add item to cart.";
      return { isError: true, ...toolResult(message, "cart") };
    }
  },
);

server.registerTool(
  "remove_from_cart",
  {
    title: "Remove From Cart",
    description: "Remove a product entirely from cart by product id.",
    inputSchema: {
      productId: z.number().int().positive().describe("Product id"),
    },
  },
  async ({ productId }) => {
    if (!cartItems.has(productId)) {
      return toolResult(`Product ${productId} is not in cart.`, "cart");
    }
    const removed = cartItems.get(productId);
    cartItems.delete(productId);
    return toolResult(`Removed ${removed?.title ?? `product ${productId}`} from cart.`, "cart");
  },
);

registerAppTool(
  server,
  "view_cart",
  {
    title: "View Cart",
    description: "Show current cart contents and subtotal.",
    _meta: { ui: { resourceUri: PRODUCTS_UI_URI } },
  },
  async () => {
    const cart = buildCartState();
    return toolResult(buildToolTextForCart(cart), "cart");
  },
);

registerAppTool(
  server,
  "checkout_cart",
  {
    title: "Checkout Cart",
    description: "Finalize checkout for all items in cart.",
    _meta: { ui: { resourceUri: PRODUCTS_UI_URI } },
  },
  async () => {
    const cart = buildCartState();
    if (cart.items.length === 0) {
      return { isError: true, ...toolResult("Cart is empty. Add items before checkout.", "cart") };
    }

    const receipt: CheckoutReceipt = {
      orderId: randomUUID().slice(0, 8).toUpperCase(),
      items: cart.items,
      totalItems: cart.totalItems,
      subtotal: cart.subtotal,
      status: "confirmed",
    };
    cartItems.clear();

    return toolResult(
      `Checkout confirmed. Order ${receipt.orderId} for ${receipt.totalItems} item(s), total $${receipt.subtotal.toFixed(
        2,
      )}.`,
      "checkout",
      { checkout: receipt },
    );
  },
);

registerAppResource(
  server,
  "Products App UI",
  PRODUCTS_UI_URI,
  {
    title: "Products UI",
    description: "Interactive catalog/cart/checkout UI.",
    mimeType: RESOURCE_MIME_TYPE,
  },
  async () => {
    const htmlPath = path.resolve(PROJECT_ROOT, "dist", "mcp-app.html");
    const html = await readFile(htmlPath, "utf-8");
    return {
      contents: [
        {
          uri: PRODUCTS_UI_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              csp: {
                resourceDomains: ["https://cdn.dummyjson.com"],
                connectDomains: [new URL(endpointConfig.productsApiEndpoint).origin],
              },
            },
          },
        },
      ],
    };
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error("Failed to start commerce-mcp server:", message);
  process.exit(1);
});
