import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import type { Product } from "../../../shared/types.js";
import "./ProductCarousel.css";

type ProductCarouselProps = {
  products: Product[];
  isLoading: boolean;
  ariaLabel?: string;
};

export function ProductCarousel({
  products,
  isLoading,
  ariaLabel = "Products carousel",
}: ProductCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  const hasProducts = products.length > 0;
  const skeletonCount = useMemo(() => Array.from({ length: 1 }, (_, i) => i), []);
  const activeProduct = hasProducts ? products[activeIndex] : null;

  useEffect(() => {
    if (!hasProducts) {
      setActiveIndex(0);
      return;
    }
    if (activeIndex > products.length - 1) {
      setActiveIndex(products.length - 1);
    }
  }, [activeIndex, hasProducts, products.length]);

  function move(direction: "left" | "right"): void {
    if (!hasProducts) return;
    const delta = direction === "left" ? -1 : 1;
    const next = Math.min(Math.max(activeIndex + delta, 0), products.length - 1);
    setActiveIndex(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (!hasProducts) return;
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        move("right");
        return;
      case "ArrowLeft":
        event.preventDefault();
        move("left");
        return;
      case "Home":
        event.preventDefault();
        setActiveIndex(0);
        return;
      case "End":
        event.preventDefault();
        setActiveIndex(products.length - 1);
        return;
      default:
        return;
    }
  }

  return (
    <section className="pc-shell" aria-label={ariaLabel}>
      <div className="pc-toolbar">
        <p className="pc-count" aria-live="polite">
          {hasProducts ? `${products.length} products` : isLoading ? "Loading products..." : "No products"}
        </p>
        <div className="pc-controls">
          <button
            className="pc-btn"
            type="button"
            onClick={() => move("left")}
            disabled={!hasProducts || activeIndex === 0}
            aria-label="Previous products"
          >
            ←
          </button>
          {hasProducts && (
            <span className="pc-position">{activeIndex + 1} / {products.length}</span>
          )}
          <button
            className="pc-btn"
            type="button"
            onClick={() => move("right")}
            disabled={!hasProducts || activeIndex === products.length - 1}
            aria-label="Next products"
          >
            →
          </button>
        </div>
      </div>

      <section className="pc-track" aria-label={ariaLabel} onKeyDown={onKeyDown}>
        {isLoading && !hasProducts
          ? skeletonCount.map((id) => (
              <div
                key={id}
                className="pc-skeleton"
                role="status"
                aria-label={`Loading product ${id + 1}`}
              />
            ))
          : activeProduct && (
              <article
                key={activeProduct.id}
                className="pc-card"
                role="group"
                aria-roledescription="slide"
                aria-label={`Product ${activeIndex + 1} of ${products.length}`}
                tabIndex={0}
              >
                {activeProduct.thumbnail ? (
                  <img
                    className="pc-image"
                    src={activeProduct.thumbnail}
                    alt={activeProduct.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                ) : null}
                <h2 className="pc-title">{activeProduct.title}</h2>
                <p className="pc-chip">{activeProduct.category}</p>
                <p className="pc-desc">{activeProduct.description}</p>
                <div className="pc-meta">
                  <span className="pc-price">${activeProduct.price.toFixed(2)}</span>
                  <div className="pc-badges">
                    <span className="pc-badge pc-badge--rating">★ {activeProduct.rating}</span>
                    <span className="pc-badge pc-badge--stock">{activeProduct.stock} in stock</span>
                  </div>
                </div>
              </article>
            )}
      </section>
    </section>
  );
}
