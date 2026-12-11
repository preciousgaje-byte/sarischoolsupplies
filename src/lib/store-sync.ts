import type { SupabaseClient } from "@supabase/supabase-js";
import type { Product } from "@/data";
import type {
  Cart,
  Order,
  OrderAddress,
  OrderStatus,
  ProfileInfo,
  ReturnRequest,
  SavedAddress,
} from "./store-types";

export function mapProductRow(row: Record<string, unknown>): Product {
  return {
    id: String(row.id),
    name: String(row.name),
    category: row.category as Product["category"],
    price: Number(row.price),
    stock: Number(row.stock),
    rating: Number(row.rating),
    reviews: Number(row.reviews),
    image: String(row.image),
    description: String(row.description),
    details: Array.isArray(row.details) ? row.details.map(String) : [],
    badge: row.badge ? String(row.badge) : undefined,
    featured: Boolean(row.featured),
  };
}

export async function fetchProductsFromSupabase(
  supabase: SupabaseClient
): Promise<Product[] | null> {
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .order("created_at", { ascending: true });
  if (error || !data) return null;
  return data.map((row) => mapProductRow(row as Record<string, unknown>));
}

export async function loadUserStoreData(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  cart: Cart;
  wishes: string[];
  orders: Order[];
  returnRequests: ReturnRequest[];
  profile: ProfileInfo | null;
  address: SavedAddress | null;
}> {
  const [cartRes, wishRes, ordersRes, returnsRes, profileRes] = await Promise.all([
    supabase
      .from("cart_items")
      .select("product_id, quantity")
      .eq("user_id", userId),
    supabase
      .from("wishlist_items")
      .select("product_id")
      .eq("user_id", userId),
    supabase
      .from("orders")
      .select("*, order_items(*)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("return_requests")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
  ]);

  const cart: Cart = {};
  for (const row of cartRes.data ?? []) {
    cart[row.product_id] = row.quantity;
  }

  const wishes = (wishRes.data ?? []).map((r) => String(r.product_id));

  const orders: Order[] = (ordersRes.data ?? []).map((o) => ({
    id: String(o.id),
    createdAt: String(o.created_at),
    estimatedDelivery: String(o.estimated_delivery),
    status: o.status as OrderStatus,
    paymentMethod: o.payment_method,
    shippingMethod: o.shipping_method,
    shippingFee: Number(o.shipping_fee),
    discount: Number(o.discount),
    subtotal: Number(o.subtotal),
    total: Number(o.total),
    address: o.address as OrderAddress,
    paymentStatus: o.payment_status,
    cancelReason: o.cancel_reason ? String(o.cancel_reason) : undefined,
    cancelledAt: o.cancelled_at ? String(o.cancelled_at) : undefined,
    items: Array.isArray(o.order_items)
      ? o.order_items.map((item: Record<string, unknown>) => ({
          productId: String(item.product_id),
          name: String(item.name),
          image: String(item.image),
          unitPrice: Number(item.unit_price),
          quantity: Number(item.quantity),
        }))
      : [],
  }));

  const returnRequests: ReturnRequest[] = (returnsRes.data ?? []).map((r) => ({
    id: String(r.id),
    orderId: String(r.order_id),
    reason: String(r.reason),
    description: String(r.description ?? ""),
    status: r.status,
    createdAt: String(r.created_at),
  }));

  const profile: ProfileInfo | null = profileRes.data
    ? {
        firstName: String(profileRes.data.first_name ?? ""),
        lastName: String(profileRes.data.last_name ?? ""),
        phone: String(profileRes.data.phone ?? ""),
      }
    : null;

  const rawAddr = profileRes.data?.default_address as Partial<SavedAddress> | undefined;
  const address: SavedAddress | null =
    rawAddr && (rawAddr.street || rawAddr.city || rawAddr.recipient)
      ? {
          label: rawAddr.label ?? "Home",
          recipient: rawAddr.recipient ?? "",
          phone: rawAddr.phone ?? "",
          street: rawAddr.street ?? "",
          apartment: rawAddr.apartment ?? "",
          city: rawAddr.city ?? "",
          province: rawAddr.province ?? "",
          postal: rawAddr.postal ?? "",
        }
      : null;

  return { cart, wishes, orders, returnRequests, profile, address };
}

export async function syncCartItem(
  supabase: SupabaseClient,
  userId: string,
  productId: string,
  quantity: number
) {
  if (quantity <= 0) {
    await supabase
      .from("cart_items")
      .delete()
      .eq("user_id", userId)
      .eq("product_id", productId);
  } else {
    await supabase.from("cart_items").upsert(
      {
        user_id: userId,
        product_id: productId,
        quantity,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,product_id" }
    );
  }
}

export async function clearCartInSupabase(
  supabase: SupabaseClient,
  userId: string
) {
  await supabase.from("cart_items").delete().eq("user_id", userId);
}

export async function syncWishlistItem(
  supabase: SupabaseClient,
  userId: string,
  productId: string,
  saved: boolean
) {
  if (saved) {
    await supabase.from("wishlist_items").upsert(
      { user_id: userId, product_id: productId },
      { onConflict: "user_id,product_id" }
    );
  } else {
    await supabase
      .from("wishlist_items")
      .delete()
      .eq("user_id", userId)
      .eq("product_id", productId);
  }
}

export async function upsertProfileInSupabase(
  supabase: SupabaseClient,
  userId: string,
  profile: ProfileInfo,
  address?: SavedAddress
) {
  const payload: Record<string, unknown> = {
    id: userId,
    first_name: profile.firstName,
    last_name: profile.lastName,
    phone: profile.phone,
    updated_at: new Date().toISOString(),
  };
  if (address) {
    payload.default_address = address;
  }
  await supabase.from("profiles").upsert(payload, { onConflict: "id" });
}

export async function createOrderInSupabase(
  supabase: SupabaseClient,
  userId: string | null,
  order: Order
): Promise<{ error: string | null }> {
  const { error: orderErr } = await supabase.from("orders").insert({
    id: order.id,
    user_id: userId,
    created_at: order.createdAt,
    estimated_delivery: order.estimatedDelivery,
    status: order.status,
    payment_method: order.paymentMethod,
    shipping_method: order.shippingMethod,
    shipping_fee: order.shippingFee,
    discount: order.discount,
    subtotal: order.subtotal,
    total: order.total,
    address: order.address,
    payment_status: order.paymentStatus,
  });

  if (orderErr) return { error: orderErr.message };

  if (order.items.length > 0) {
    const { error: itemsErr } = await supabase.from("order_items").insert(
      order.items.map((item) => ({
        order_id: order.id,
        product_id: item.productId,
        name: item.name,
        image: item.image,
        unit_price: item.unitPrice,
        quantity: item.quantity,
      }))
    );
    if (itemsErr) return { error: itemsErr.message };
  }

  return { error: null };
}

export async function updateOrderStatusInSupabase(
  supabase: SupabaseClient,
  orderId: string,
  status: OrderStatus,
  cancel?: { reason: string; cancelledAt?: string }
): Promise<{ error: string | null }> {
  const patch: Record<string, unknown> = { status };
  if (status === "Cancelled" && cancel) {
    patch.cancel_reason = cancel.reason;
    patch.cancelled_at = cancel.cancelledAt ?? new Date().toISOString();
  }
  const { error } = await supabase.from("orders").update(patch).eq("id", orderId);
  return { error: error ? error.message : null };
}

export async function createReturnRequestInSupabase(
  supabase: SupabaseClient,
  userId: string | null,
  ret: ReturnRequest
): Promise<{ error: string | null }> {
  const { error } = await supabase.from("return_requests").insert({
    id: ret.id,
    order_id: ret.orderId,
    user_id: userId,
    reason: ret.reason,
    description: ret.description,
    status: ret.status,
    created_at: ret.createdAt,
  });
  return { error: error ? error.message : null };
}
