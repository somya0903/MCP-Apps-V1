import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProductCarousel } from "./ProductCarousel.js";
import type { Product } from "../../../shared/types.js";

const products: Product[] = [
  {
    id: 1,
    title: "Product One",
    description: "Description one",
    category: "beauty",
    price: 10,
    rating: 4.5,
    stock: 20,
    thumbnail: "https://cdn.test/one.jpg",
  },
  {
    id: 2,
    title: "Product Two",
    description: "Description two",
    category: "home",
    price: 20,
    rating: 4.2,
    stock: 8,
    thumbnail: "https://cdn.test/two.jpg",
  },
];

describe("ProductCarousel", () => {
  it("renders skeleton cards while loading", () => {
    render(<ProductCarousel products={[]} isLoading />);
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("supports keyboard navigation with arrow keys", async () => {
    const user = userEvent.setup();
    render(<ProductCarousel products={products} isLoading={false} />);

    const activeSlide = screen.getByRole("group", { name: "Product 1 of 2" });
    expect(activeSlide).toBeInTheDocument();
    activeSlide.focus();

    await user.keyboard("{ArrowRight}");

    expect(screen.getByRole("group", { name: "Product 2 of 2" })).toBeInTheDocument();
    expect(screen.getByText("Product Two")).toBeInTheDocument();
  });

  it("lazy loads product images", () => {
    render(<ProductCarousel products={products} isLoading={false} />);
    const image = screen.getByAltText("Product One");
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image).toHaveAttribute("decoding", "async");
  });
});
