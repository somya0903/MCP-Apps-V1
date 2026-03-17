import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { ProductCarousel } from "./components/ProductCarousel/ProductCarousel.js";
import { hostSupportsToolCalls } from "./lib/host/capabilities.js";
import type { AppView, CartState, CheckoutReceipt, Product } from "../shared/types.js";

type ToolResult = {
  content?: Array<{ type?: string; text?: string }>;
  structuredContent?: {
    view?: AppView;
    products?: Product[];
    total?: number;
    cart?: CartState;
    checkout?: CheckoutReceipt;
    authRequired?: boolean;
  };
  isError?: boolean;
};

const emptyCart: CartState = { items: [], totalItems: 0, subtotal: 0 };

function extractErrorMessage(result: ToolResult): string {
  const textBlock = result.content?.find((item) => item.type === "text" && typeof item.text === "string");
  return textBlock?.text ?? "Unknown server error.";
}

function ProductsApp() {
  const [view, setView] = useState<AppView>("catalog");
  const [limitInput, setLimitInput] = useState("8");
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [cart, setCart] = useState<CartState>(emptyCart);
  const [receipt, setReceipt] = useState<CheckoutReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const pendingCartResultRef = useRef<ToolResult | null>(null);
  const cartFlushTimerRef = useRef<number | null>(null);

  function applyToolResult(parsed: ToolResult): void {
    if (parsed.structuredContent?.view) setView(parsed.structuredContent.view);
    if (parsed.structuredContent?.products) setProducts(parsed.structuredContent.products);
    if (typeof parsed.structuredContent?.total === "number") setTotal(parsed.structuredContent.total);
    if (parsed.structuredContent?.cart) setCart(parsed.structuredContent.cart);
    if (parsed.structuredContent?.checkout) setReceipt(parsed.structuredContent.checkout);
    setError(parsed.isError ? extractErrorMessage(parsed) : null);
  }

  const { app, isConnected, error: appConnectionError } = useApp({
    appInfo: { name: "products-app-ui", version: "1.3.0" },
    capabilities: { tools: {} },
    onAppCreated(createdApp) {
      createdApp.ontoolresult = (result) => {
        const parsed = result as ToolResult;
        const targetView = parsed.structuredContent?.view;
        const shouldCoalesceCartUpdate = targetView === "cart";

        if (!shouldCoalesceCartUpdate) {
          if (cartFlushTimerRef.current !== null) {
            window.clearTimeout(cartFlushTimerRef.current);
            cartFlushTimerRef.current = null;
          }
          pendingCartResultRef.current = null;
          applyToolResult(parsed);
          return;
        }

        pendingCartResultRef.current = parsed;
        if (cartFlushTimerRef.current !== null) {
          window.clearTimeout(cartFlushTimerRef.current);
        }

        cartFlushTimerRef.current = window.setTimeout(() => {
          if (pendingCartResultRef.current) {
            applyToolResult(pendingCartResultRef.current);
          }
          pendingCartResultRef.current = null;
          cartFlushTimerRef.current = null;
        }, 300);
      };
    },
  });

  useEffect(() => {
    return () => {
      if (cartFlushTimerRef.current !== null) {
        window.clearTimeout(cartFlushTimerRef.current);
      }
    };
  }, []);

  const hostContext = useMemo(() => app?.getHostContext(), [app]);
  useHostStyles(app, hostContext);

  const displayError = error ?? appConnectionError?.message ?? null;

  async function callTool(name: string, args: Record<string, unknown> = {}): Promise<ToolResult | null> {
    setError(null);
    if (!app || !isConnected) {
      setError("Host connection is not ready.");
      return null;
    }
    if (!hostSupportsToolCalls(app)) {
      setError("Host does not support tool calls in this context.");
      return null;
    }

    setIsLoading(true);
    try {
      return (await app.callServerTool({ name, arguments: args })) as ToolResult;
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : `Failed to call ${name}.`;
      const offlinePrefix = navigator.onLine ? "" : "You appear to be offline. ";
      setError(`${offlinePrefix}${message}`);
      return null;
    } finally {
      setIsLoading(false);
    }
  }

  async function loadProducts(event?: FormEvent<HTMLFormElement>): Promise<void> {
    event?.preventDefault();
    const parsedLimit = Number(limitInput);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 30) {
      setError("Limit must be an integer between 1 and 30.");
      return;
    }
    await callTool("list_products", { limit: parsedLimit });
  }

  async function checkout(): Promise<void> {
    await callTool("checkout_cart");
  }

  return (
    <main className="page">
      <section className="card">
        <header className="hero">
          <div>
            <p className="eyebrow">MCP Commerce</p>
            <h1>Catalog, Cart, Checkout</h1>
            <p className="muted">
              Chat can drive tools: `list_products`, `add_to_cart`, `view_cart`, `checkout_cart`.
            </p>
          </div>
          <span className={`status ${isConnected ? "ok" : "warn"}`}>
            {isConnected ? "Connected" : "Connecting..."}
          </span>
        </header>

        <nav className="tabs" aria-label="Views">
          <button className={view === "catalog" ? "tab active" : "tab"} onClick={() => setView("catalog")}>
            Catalog
          </button>
          <button className={view === "cart" ? "tab active" : "tab"} onClick={() => setView("cart")}>
            Cart ({cart.totalItems})
          </button>
          <button className={view === "checkout" ? "tab active" : "tab"} onClick={() => setView("checkout")}>
            Checkout
          </button>
        </nav>

        {view === "catalog" ? (
          <>
            <form onSubmit={loadProducts} className="form">
              <label htmlFor="limit">Limit (1-30)</label>
              <input
                id="limit"
                inputMode="numeric"
                value={limitInput}
                onChange={(event) => setLimitInput(event.target.value)}
                placeholder="8"
              />
              <button className="primary" type="submit" disabled={isLoading || !isConnected}>
                {isLoading ? "Loading..." : "Load Products"}
              </button>
            </form>

            <div className="stats">
              <div className="stat">
                <span>Products</span>
                <strong>{products.length}</strong>
              </div>
              <div className="stat">
                <span>Total API Items</span>
                <strong>{total}</strong>
              </div>
              <div className="stat">
                <span>Cart Subtotal</span>
                <strong>${cart.subtotal.toFixed(2)}</strong>
              </div>
            </div>

            <ProductCarousel products={products} isLoading={isLoading} />
          </>
        ) : null}

        {view === "cart" ? (
          <section className="panel">
            <h2>Cart</h2>
            {cart.items.length === 0 ? <p className="muted">Cart is empty.</p> : null}
            {cart.items.map((item) => (
              <article key={item.productId} className="cart-row">
                <div>
                  <strong>{item.title}</strong>
                  <p className="muted">Qty {item.quantity}</p>
                </div>
                <div>
                  ${(item.price * item.quantity).toFixed(2)}
                </div>
              </article>
            ))}
            <p className="total">Subtotal: ${cart.subtotal.toFixed(2)}</p>
            <div className="actions">
              <button className="primary" type="button" disabled={cart.items.length === 0 || isLoading} onClick={checkout}>
                {isLoading ? "Processing..." : "Checkout"}
              </button>
              <button className="ghost" type="button" onClick={() => void callTool("view_cart")} disabled={isLoading}>
                Refresh Cart
              </button>
            </div>
          </section>
        ) : null}

        {view === "checkout" ? (
          <section className="panel">
            <h2>Checkout</h2>
            {receipt ? (
              <>
                <p className="muted">Order {receipt.orderId} confirmed.</p>
                <p className="total">
                  {receipt.totalItems} item(s), total ${receipt.subtotal.toFixed(2)}
                </p>
              </>
            ) : (
              <p className="muted">No checkout receipt yet. Complete checkout from cart or via chat tool.</p>
            )}
          </section>
        ) : null}

        {displayError ? <p className="error">{displayError}</p> : null}
      </section>
    </main>
  );
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root element");

createRoot(rootElement).render(
  <>
    <style>{`
      :root { color-scheme: light dark; }
      *, *::before, *::after { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: var(--font-sans, "Inter", "Avenir Next", "Segoe UI", sans-serif);
        background:
          radial-gradient(ellipse at 15% 0%, rgba(99, 102, 241, 0.16) 0%, transparent 42%),
          radial-gradient(ellipse at 88% 12%, rgba(16, 185, 129, 0.12) 0%, transparent 36%),
          radial-gradient(ellipse at 50% 100%, rgba(236, 72, 153, 0.08) 0%, transparent 40%),
          var(--color-background-primary, #f1f5f9);
        color: var(--color-text-primary, #0f172a);
        min-height: 100vh;
      }
      .page { width: 100%; max-width: 100vw; display: grid; place-items: start center; padding: 24px 16px; overflow-x: hidden; min-height: 100vh; }
      .card {
        width: 100%; max-width: 960px; padding: 28px 28px 24px;
        background: color-mix(in srgb, white 90%, transparent);
        backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
        border: 1px solid rgba(255, 255, 255, 0.7);
        border-radius: 20px;
        box-shadow: 0 1px 3px rgba(0,0,0,0.04), 0 8px 32px rgba(0,0,0,0.08);
      }
      .hero { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
      .eyebrow { margin: 0; font-size: 0.7rem; letter-spacing: 0.15em; text-transform: uppercase; font-weight: 700; color: #6366f1; }
      h1 { margin: 6px 0 0; font-size: clamp(1.4rem, 1.2rem + 1.2vw, 2rem); line-height: 1.1; font-weight: 800; letter-spacing: -0.03em; }
      h2 { margin: 0 0 12px; font-size: 1.1rem; font-weight: 700; letter-spacing: -0.02em; }
      .muted { margin-top: 8px; color: var(--color-text-secondary, #64748b); font-size: 0.9rem; line-height: 1.5; }
      .status { padding: 6px 12px; border-radius: 999px; font-size: 0.78rem; font-weight: 700; letter-spacing: 0.02em; white-space: nowrap; flex-shrink: 0; }
      .status.ok { background: color-mix(in srgb, #10b981 15%, transparent); color: #059669; border: 1px solid color-mix(in srgb, #10b981 30%, transparent); }
      .status.warn { background: color-mix(in srgb, #f59e0b 15%, transparent); color: #d97706; border: 1px solid color-mix(in srgb, #f59e0b 30%, transparent); }
      .tabs { margin-top: 20px; display: flex; gap: 0; border-bottom: 1.5px solid color-mix(in srgb, var(--color-border-primary, #e2e8f0) 80%, transparent); }
      .tab { border: none; border-bottom: 2.5px solid transparent; margin-bottom: -1.5px; background: transparent; padding: 10px 18px; font: inherit; font-size: 0.9rem; font-weight: 500; color: var(--color-text-secondary, #64748b); cursor: pointer; transition: color 0.15s, border-color 0.15s; border-radius: 0; }
      .tab:hover:not(.active) { color: var(--color-text-primary, #0f172a); }
      .tab.active { color: #6366f1; border-bottom-color: #6366f1; font-weight: 600; }
      .form { margin-top: 20px; display: grid; grid-template-columns: 160px 1fr auto; gap: 10px 12px; align-items: end; }
      label { grid-column: 1 / -1; font-size: 0.73rem; font-weight: 600; color: var(--color-text-secondary, #64748b); letter-spacing: 0.06em; text-transform: uppercase; }
      input { border: 1.5px solid color-mix(in srgb, var(--color-border-primary, #e2e8f0) 90%, transparent); border-radius: 10px; padding: 10px 14px; font: inherit; font-size: 0.95rem; background: color-mix(in srgb, white 80%, transparent); transition: border-color 0.15s, box-shadow 0.15s; outline: none; }
      input:focus { border-color: #6366f1; box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.12); }
      .primary { border: 0; border-radius: 10px; padding: 10px 18px; font: inherit; font-weight: 600; font-size: 0.9rem; background: linear-gradient(135deg, #6366f1, #4f46e5); color: #fff; cursor: pointer; transition: opacity 0.15s, transform 0.1s, box-shadow 0.15s; box-shadow: 0 2px 8px rgba(99, 102, 241, 0.35); white-space: nowrap; }
      .primary:hover:not(:disabled) { box-shadow: 0 4px 16px rgba(99, 102, 241, 0.45); transform: translateY(-1px); }
      .primary:active:not(:disabled) { transform: translateY(0); }
      .primary:disabled { opacity: 0.55; cursor: not-allowed; }
      .ghost { border: 1.5px solid color-mix(in srgb, var(--color-border-primary, #e2e8f0) 90%, transparent); border-radius: 10px; padding: 10px 18px; font: inherit; font-weight: 600; font-size: 0.9rem; background: transparent; cursor: pointer; transition: background 0.15s, border-color 0.15s; white-space: nowrap; color: inherit; }
      .ghost:hover:not(:disabled) { background: color-mix(in srgb, var(--color-text-primary, #0f172a) 5%, transparent); }
      .ghost:disabled { opacity: 0.55; cursor: not-allowed; }
      .stats { margin-top: 20px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
      .stat { border-radius: 12px; padding: 14px 16px; background: color-mix(in srgb, white 70%, transparent); border: 1px solid color-mix(in srgb, var(--color-border-primary, #e2e8f0) 60%, transparent); border-top: 3px solid transparent; }
      .stat:nth-child(1) { border-top-color: #6366f1; }
      .stat:nth-child(2) { border-top-color: #10b981; }
      .stat:nth-child(3) { border-top-color: #ec4899; }
      .stat span { display: block; font-size: 0.72rem; color: var(--color-text-secondary, #64748b); font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em; }
      .stat strong { display: block; margin-top: 6px; font-size: 1.25rem; font-weight: 800; letter-spacing: -0.03em; }
      .panel { margin-top: 20px; border: 1px solid color-mix(in srgb, var(--color-border-primary, #e2e8f0) 70%, transparent); border-radius: 14px; padding: 18px; background: color-mix(in srgb, white 50%, transparent); }
      .cart-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid color-mix(in srgb, var(--color-border-primary, #e2e8f0) 50%, transparent); }
      .cart-row:last-of-type { border-bottom: 0; }
      .cart-row strong { font-size: 0.95rem; }
      .cart-row .muted { margin-top: 2px; font-size: 0.82rem; }
      .total { margin-top: 14px; padding-top: 12px; border-top: 1.5px solid color-mix(in srgb, var(--color-border-primary, #e2e8f0) 70%, transparent); font-weight: 800; font-size: 1.05rem; }
      .actions { margin-top: 14px; display: flex; gap: 10px; flex-wrap: wrap; }
      .error { margin-top: 16px; color: #dc2626; background: color-mix(in srgb, #dc2626 8%, transparent); border: 1px solid color-mix(in srgb, #dc2626 20%, transparent); border-radius: 10px; padding: 12px 16px; font-size: 0.9rem; overflow-wrap: anywhere; }
      @media (max-width: 760px) {
        .card { padding: 20px 16px; }
        .hero { flex-direction: column; align-items: flex-start; }
        .form { grid-template-columns: 1fr; }
        .primary, .ghost { width: 100%; }
        .stats { grid-template-columns: 1fr; }
        .tab { padding: 9px 14px; font-size: 0.85rem; }
      }
    `}</style>
    <ProductsApp />
  </>,
);
