export type Cart = Record<string, number>;

export type OrderStatus =
  | "To Pay"
  | "To Ship"
  | "To Receive"
  | "Completed"
  | "Cancelled"
  | "Return/Refund";

export type PaymentMethod =
  | "Cash on delivery"
  | "GCash"
  | "Maya"
  | "Credit / debit card"
  // older saved orders
  | "GCash — demo only"
  | "Credit / debit card — demo only";

export type ShippingMethod = "standard" | "express" | "pickup";

export type OrderItem = {
  productId: string;
  name: string;
  image: string;
  unitPrice: number;
  quantity: number;
};

export type OrderAddress = {
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  street: string;
  city: string;
  province: string;
  postal: string;
};

export type Order = {
  id: string;
  createdAt: string;
  estimatedDelivery: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  shippingMethod: ShippingMethod;
  shippingFee: number;
  discount: number;
  subtotal: number;
  total: number;
  address: OrderAddress;
  items: OrderItem[];
  paymentStatus: "Pending" | "Pay on delivery";
  paymentDetails?: string;
  cancelReason?: string;
  cancelledAt?: string;
};

export type ReturnRequest = {
  id: string;
  orderId: string;
  reason: string;
  description: string;
  status: "Requested" | "Under review" | "Approved" | "Rejected" | "Refunded";
  createdAt: string;
};

export type ProfileInfo = {
  firstName: string;
  lastName: string;
  phone: string;
};

export type SavedAddress = {
  label: string;
  recipient: string;
  phone: string;
  street: string;
  apartment: string;
  city: string;
  province: string;
  postal: string;
};
