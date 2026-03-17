import { createServer } from "node:http";

const port = Number(process.env.MOCK_PRODUCTS_PORT ?? "5055");
const requireAuth = process.env.MOCK_REQUIRE_AUTH === "true";
const validToken = process.env.MOCK_BEARER_TOKEN ?? "mock-token";
const etag = 'W/"products-v1"';

const payload = {
  products: [
    {
      id: 1,
      title: "Mock Keyboard",
      description: "Mechanical keyboard for testing UI rendering.",
      category: "electronics",
      price: 79.99,
      rating: 4.5,
      stock: 14,
      thumbnail: "https://cdn.dummyjson.com/product-images/beauty/essence-mascara-lash-princess/thumbnail.webp",
    },
    {
      id: 2,
      title: "Mock Chair",
      description: "Ergonomic chair for local integration tests.",
      category: "furniture",
      price: 129.99,
      rating: 4.2,
      stock: 6,
      thumbnail: "https://cdn.dummyjson.com/product-images/beauty/essence-mascara-lash-princess/thumbnail.webp",
    },
  ],
  total: 2,
  skip: 0,
  limit: 2,
};

const server = createServer((req, res) => {
  if (!req.url) {
    res.writeHead(400).end("Invalid request");
    return;
  }

  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname !== "/products") {
    res.writeHead(404).end("Not found");
    return;
  }

  if (requireAuth) {
    const auth = req.headers.authorization;
    if (auth !== `Bearer ${validToken}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "Unauthorized" }));
      return;
    }
  }

  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag });
    res.end();
    return;
  }

  if (url.searchParams.get("fail") === "429") {
    res.writeHead(429, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "Too Many Requests" }));
    return;
  }

  const limit = Number(url.searchParams.get("limit") ?? payload.limit);
  const products = payload.products.slice(0, Math.max(1, Math.min(limit, payload.products.length)));

  res.writeHead(200, {
    "Content-Type": "application/json",
    ETag: etag,
  });
  res.end(
    JSON.stringify({
      ...payload,
      products,
      limit: products.length,
      total: products.length,
    }),
  );
});

server.listen(port, () => {
  console.log(`Mock products server running at http://localhost:${port}/products`);
});

