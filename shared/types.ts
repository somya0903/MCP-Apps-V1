export type Product = {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  rating: number;
  stock: number;
  thumbnail?: string;
};

export type ProductsResponse = {
  products: Product[];
  total: number;
  skip: number;
  limit: number;
};

export type AppView = "catalog" | "cart" | "checkout";

export type CartItem = {
  productId: number;
  title: string;
  price: number;
  quantity: number;
  thumbnail?: string;
};

export type CartState = {
  items: CartItem[];
  totalItems: number;
  subtotal: number;
};

export type CheckoutReceipt = {
  orderId: string;
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  status: "confirmed";
};
