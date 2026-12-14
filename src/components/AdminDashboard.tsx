"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { ForgotPassword, PasswordRecoveryDialog, isRecoveryLink } from "@/components/PasswordReset";
import { categories, peso, products as defaultProducts, type Category, type Product } from "@/data";
import { getSupabaseAdminClient } from "@/lib/supabase/client";
import { mapProductRow } from "@/lib/store-sync";
import type { Order, OrderAddress, OrderStatus, ReturnRequest } from "@/lib/store-types";
import SupplierProfiles from "@/components/SupplierProfiles";
import SalesTrend from "@/components/SalesTrend";
import SalesAnalytics from "@/components/SalesAnalytics";

type AdminTab =
  | "overview"
  | "orders"
  | "products"
  | "inventory"
  | "suppliers"
  | "customers"
  | "transactions"
  | "reports"
  | "returns"
  | "settings";

const ORDER_STATUSES: OrderStatus[] = [
  "To Pay",
  "To Ship",
  "To Receive",
  "Completed",
  "Cancelled",
  "Return/Refund",
];

const RETURN_STATUSES: ReturnRequest["status"][] = [
  "Requested",
  "Under review",
  "Approved",
  "Rejected",
  "Refunded",
];

/**
 * Supabase returns at most 1,000 rows per request, so read big tables page by page.
 * Pass a function that builds the query for a given row range.
 */
async function fetchAllPages(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildQuery: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>
) {
  const pageSize = 1000;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: any[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery(from, from + pageSize - 1);
    if (error) return { data: rows, error: error.message };
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return { data: rows, error: null as string | null };
}

export default function AdminDashboard() {
  const supabase = useMemo(() => getSupabaseAdminClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCheckError, setAdminCheckError] = useState("");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);

  const [tab, setTab] = useState<AdminTab>("overview");
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState("");
  const [toast, setToast] = useState("");
  const [liveSynced, setLiveSynced] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Filters
  const [orderFilter, setOrderFilter] = useState<string>("All");
  const [orderSearch, setOrderSearch] = useState("");
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const [productSearch, setProductSearch] = useState("");
  const [productCat, setProductCat] = useState<string>("All");
  const [showAddProduct, setShowAddProduct] = useState(false);

  // Inventory, Customers, Transactions, Settings state
  const [inventoryFilter, setInventoryFilter] = useState<"All" | "Healthy" | "Low" | "Out">("All");
  const [inventorySearch, setInventorySearch] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [txMethodFilter, setTxMethodFilter] = useState<string>("All");
  const [txSearch, setTxSearch] = useState("");
  const [storeName, setStoreName] = useState("Sari School Supplies");
  const [supportEmail, setSupportEmail] = useState("support@sarischoolsupplies.ph");
  const [freeShippingMin, setFreeShippingMin] = useState(1500);
  const [lowStockThreshold, setLowStockThreshold] = useState(15);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 2500);
  };

  const fetchAdminData = useCallback(async (silent = false) => {
    if (!supabase) return;
    if (!silent) setLoadingData(true);
    setDataError("");
    try {
      const [prodRes, ordRes, retRes] = await Promise.all([
        fetchAllPages((from, to) =>
          supabase
            .from("products")
            .select("*")
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to)
        ),
        fetchAllPages((from, to) =>
          supabase
            .from("orders")
            .select("*, order_items(*)")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to)
        ),
        fetchAllPages((from, to) =>
          supabase
            .from("return_requests")
            .select("*")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to)
        ),
      ]);

      const firstError = prodRes.error ?? ordRes.error ?? retRes.error;
      if (firstError) {
        setDataError(firstError);
      }

      if (prodRes.data) {
        setProducts(
          prodRes.data.map((r) => mapProductRow(r as Record<string, unknown>))
        );
      }

      if (ordRes.data) {
        setOrders(
          ordRes.data.map((o) => ({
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
          }))
        );
      }

      if (retRes.data) {
        setReturns(
          retRes.data.map((r) => ({
            id: String(r.id),
            orderId: String(r.order_id),
            reason: String(r.reason),
            description: String(r.description ?? ""),
            status: r.status,
            createdAt: String(r.created_at),
          }))
        );
      }

      setLastSyncedAt(
        new Date().toLocaleTimeString("en-PH", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
    } finally {
      setLoadingData(false);
    }
  }, [supabase]);

  const verifyAdminAndLoad = useCallback(
    async (currentUser: User | null) => {
      setUser(currentUser);
      if (!supabase || !currentUser?.email) {
        setIsAdmin(false);
        setCheckingAuth(false);
        return;
      }

      const { data: adminRow, error: adminErr } = await supabase
        .from("admin_users")
        .select("email")
        .ilike("email", currentUser.email)
        .maybeSingle();

      setAdminCheckError(adminErr ? adminErr.message : "");
      const allowed = Boolean(adminRow);
      setIsAdmin(allowed);
      setCheckingAuth(false);

      if (!allowed) return;

      await fetchAdminData();
    },
    [supabase, fetchAdminData]
  );

  const loadLocalDemoData = useCallback(() => {
    setProducts(defaultProducts);
    try {
      const rawOrders = localStorage.getItem("paper-orders-v4");
      if (rawOrders) setOrders(JSON.parse(rawOrders) as Order[]);
    } catch {}
    try {
      const rawReturns = localStorage.getItem("paper-returns-v4");
      if (rawReturns) setReturns(JSON.parse(rawReturns) as ReturnRequest[]);
    } catch {}
  }, []);

  useEffect(() => {
    if (!supabase) {
      loadLocalDemoData();
      setIsAdmin(true);
      setCheckingAuth(false);
      return;
    }
    if (isRecoveryLink()) setRecoveryOpen(true);
    supabase.auth.getUser().then(({ data }) => {
      void verifyAdminAndLoad(data.user ?? null);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setRecoveryOpen(true);
      void verifyAdminAndLoad(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, [supabase, verifyAdminAndLoad, loadLocalDemoData]);

  useEffect(() => {
    if (!supabase || !isAdmin) {
      setLiveSynced(false);
      return;
    }
    const channel = supabase
      .channel("admin-live-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        (payload) => {
          void fetchAdminData();
          if (payload.eventType === "INSERT") {
            notify("New order received & synced!");
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "order_items" },
        () => {
          void fetchAdminData();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        () => {
          void fetchAdminData();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "return_requests" },
        (payload) => {
          void fetchAdminData();
          if (payload.eventType === "INSERT") {
            notify("New return request received!");
          }
        }
      )
      .subscribe((status) => {
        setLiveSynced(status === "SUBSCRIBED");
      });

    return () => {
      setLiveSynced(false);
      void supabase.removeChannel(channel);
    };
  }, [supabase, isAdmin, fetchAdminData]);

  // Backup refresh: reload orders every 30 seconds, in case Realtime is not turned on in Supabase.
  useEffect(() => {
    if (!supabase || !isAdmin) return;
    const timer = setInterval(() => {
      void fetchAdminData(true);
    }, 30000);
    return () => clearInterval(timer);
  }, [supabase, isAdmin, fetchAdminData]);

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) setAuthError(error.message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setIsAdmin(false);
    setUser(null);
  };

  const updateOrderStatus = async (orderId: string, status: OrderStatus) => {
    if (!supabase) {
      setOrders((prev) => {
        const next = prev.map((o) => (o.id === orderId ? { ...o, status } : o));
        try { localStorage.setItem("paper-orders-v4", JSON.stringify(next)); } catch {}
        return next;
      });
      notify(`Order ${orderId} updated to ${status}`);
      return;
    }
    const { error } = await supabase
      .from("orders")
      .update({ status })
      .eq("id", orderId);
    if (error) {
      notify(`Failed: ${error.message}`);
      return;
    }
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status } : o))
    );
    notify(`Order ${orderId} updated to ${status}`);
  };

  const updateReturnStatus = async (
    retId: string,
    status: ReturnRequest["status"]
  ) => {
    if (!supabase) {
      setReturns((prev) => {
        const next = prev.map((r) => (r.id === retId ? { ...r, status } : r));
        try { localStorage.setItem("paper-returns-v4", JSON.stringify(next)); } catch {}
        return next;
      });
      notify(`Return ${retId} marked ${status}`);
      return;
    }
    const { error } = await supabase
      .from("return_requests")
      .update({ status })
      .eq("id", retId);
    if (error) {
      notify(`Failed: ${error.message}`);
      return;
    }
    setReturns((prev) =>
      prev.map((r) => (r.id === retId ? { ...r, status } : r))
    );
    notify(`Return ${retId} marked ${status}`);
  };

  const updateProductField = async (
    id: string,
    patch: Partial<Pick<Product, "price" | "stock" | "featured" | "badge">>
  ) => {
    if (!supabase) {
      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
      );
      notify("Product updated (local demo)");
      return;
    }
    const { error } = await supabase.from("products").update(patch).eq("id", id);
    if (error) {
      notify(`Failed: ${error.message}`);
      return;
    }
    setProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
    );
    notify("Product updated");
  };

  const deleteProduct = async (id: string) => {
    if (!supabase) {
      setProducts((prev) => prev.filter((p) => p.id !== id));
      notify("Product removed (local demo)");
      return;
    }
    const { error } = await supabase.from("products").delete().eq("id", id);
    if (error) {
      notify(`Failed: ${error.message}`);
      return;
    }
    setProducts((prev) => prev.filter((p) => p.id !== id));
    notify("Product deleted");
  };

  const createProduct = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!supabase) return;
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    const id =
      String(f.get("id") ?? "").trim() ||
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");

    const newProduct: Product = {
      id,
      name,
      category: String(f.get("category")) as Category,
      price: Number(f.get("price") ?? 0),
      stock: Number(f.get("stock") ?? 0),
      rating: 5.0,
      reviews: 0,
      image: String(f.get("image") ?? "").trim() || "/products/spiral-notebook.webp",
      description: String(f.get("description") ?? "").trim(),
      details: String(f.get("details") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      badge: String(f.get("badge") ?? "").trim() || undefined,
      featured: Boolean(f.get("featured")),
    };

    const { error } = await supabase.from("products").insert({
      id: newProduct.id,
      name: newProduct.name,
      category: newProduct.category,
      price: newProduct.price,
      stock: newProduct.stock,
      rating: newProduct.rating,
      reviews: newProduct.reviews,
      image: newProduct.image,
      description: newProduct.description,
      details: newProduct.details,
      badge: newProduct.badge ?? null,
      featured: Boolean(newProduct.featured),
    });

    if (error) {
      notify(`Failed: ${error.message}`);
      return;
    }

    setProducts((prev) => [...prev, newProduct]);
    setShowAddProduct(false);
    e.currentTarget.reset();
    notify(`Added ${newProduct.name}`);
  };

  if (checkingAuth) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-[var(--paper)] text-[var(--green)]">
        <p className="text-sm text-[var(--muted)]">Verifying admin session...</p>
      </main>
    );
  }

  const recoveryDialog = recoveryOpen ? (
    <PasswordRecoveryDialog supabase={supabase} onClose={() => setRecoveryOpen(false)} />
  ) : null;

  if (supabase && !user) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-[var(--paper)] text-[var(--green)]">
        {recoveryDialog}
        <div className="max-w-md w-full p-8 border border-[var(--line)] rounded-md bg-white space-y-6">
          <div>
            <p className="eyebrow">SARI SCHOOL SUPPLIES · INTERNAL</p>
            <h1 className="text-3xl font-serif">Admin sign in</h1>
            <p className="text-xs text-[var(--muted)] mt-1">
              Authorized staff only.
            </p>
          </div>
          <form onSubmit={handleSignIn} className="space-y-4">
            <label className="block text-xs font-semibold space-y-1.5">
              <span>Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                className="w-full p-2.5 border border-[var(--line)] rounded bg-white text-sm"
              />
            </label>
            <label className="block text-xs font-semibold space-y-1.5">
              <span>Password</span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full p-2.5 border border-[var(--line)] rounded bg-white text-sm"
              />
            </label>
            {authError && (
              <p className="text-xs text-[var(--terra)]">{authError}</p>
            )}
            <button
              type="submit"
              disabled={authBusy}
              className="primary w-full"
            >
              {authBusy ? "Signing in..." : "Sign in to Admin"}
            </button>
          </form>
          <ForgotPassword supabase={supabase} redirectPath="/admin" initialEmail={email} />
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-[var(--paper)] text-[var(--green)]">
        {recoveryDialog}
        <div className="max-w-md w-full p-8 border border-[var(--line)] rounded-md bg-white space-y-4">
          <p className="eyebrow">ACCESS DENIED</p>
          <h1 className="text-3xl font-serif">Not an admin account</h1>
          <p className="text-sm text-[var(--muted)] leading-relaxed">
            Signed in as <strong>{user?.email}</strong>, which is not listed in{" "}
            <code>public.admin_users</code>.
          </p>
          {adminCheckError && (
            <p className="text-xs p-2.5 rounded bg-[#f8e7e2] text-[var(--terra)]">
              <strong>Supabase error:</strong> {adminCheckError}
            </p>
          )}
          <div className="flex gap-2">
            <button
              onClick={() => void verifyAdminAndLoad(user)}
              className="primary flex-1"
            >
              Retry check
            </button>
            <button onClick={handleSignOut} className="secondary flex-1">
              Sign out
            </button>
          </div>
        </div>
      </main>
    );
  }

  const activeOrders = orders.filter((o) => o.status !== "Cancelled");
  const totalRevenue = activeOrders.reduce((sum, o) => sum + o.total, 0);
  const completedOrders = orders.filter((o) => o.status === "Completed").length;
  const avgOrderValue =
    activeOrders.length > 0 ? Math.round(totalRevenue / activeOrders.length) : 0;
  const pendingOrders = orders.filter(
    (o) => o.status === "To Pay" || o.status === "To Ship"
  ).length;
  const lowStockProducts = products.filter((p) => p.stock <= lowStockThreshold);
  const outOfStockCount = products.filter((p) => p.stock === 0).length;
  const totalUnitsInStock = products.reduce((sum, p) => sum + p.stock, 0);
  const totalInventoryValue = products.reduce((sum, p) => sum + p.price * p.stock, 0);
  const openReturns = returns.filter(
    (r) => r.status === "Requested" || r.status === "Under review"
  ).length;
  // Orders marked Return/Refund that have no matching return request saved in Supabase
  const returnOrderIds = new Set(returns.map((r) => r.orderId));
  const refundOrdersNoRequest = orders.filter(
    (o) => o.status === "Return/Refund" && !returnOrderIds.has(o.id)
  );

  // Customers aggregated from orders
  const customerMap = new Map<
    string,
    {
      key: string;
      name: string;
      email: string;
      phone: string;
      location: string;
      ordersCount: number;
      totalSpent: number;
      lastOrderAt: string;
    }
  >();
  for (const o of orders) {
    const emailKey = (o.address.email || `${o.address.firstName} ${o.address.lastName}`)
      .trim()
      .toLowerCase();
    if (!emailKey) continue;
    const prev = customerMap.get(emailKey);
    const fullName = `${o.address.firstName} ${o.address.lastName}`.trim() || emailKey;
    const loc = [o.address.city, o.address.province].filter(Boolean).join(", ");
    const spent = o.status !== "Cancelled" ? o.total : 0;
    if (!prev) {
      customerMap.set(emailKey, {
        key: emailKey,
        name: fullName,
        email: o.address.email || "—",
        phone: o.address.phone || "—",
        location: loc || "—",
        ordersCount: 1,
        totalSpent: spent,
        lastOrderAt: o.createdAt,
      });
    } else {
      prev.ordersCount += 1;
      prev.totalSpent += spent;
      if (new Date(o.createdAt) > new Date(prev.lastOrderAt)) {
        prev.lastOrderAt = o.createdAt;
        if (loc) prev.location = loc;
        if (o.address.phone) prev.phone = o.address.phone;
      }
    }
  }
  const customersList = Array.from(customerMap.values()).sort(
    (a, b) => b.totalSpent - a.totalSpent
  );
  const uniqueCustomers = customersList.length;

  const filteredInventory = products.filter((p) => {
    const matchesFilter =
      inventoryFilter === "All" ||
      (inventoryFilter === "Healthy" && p.stock > lowStockThreshold) ||
      (inventoryFilter === "Low" && p.stock > 0 && p.stock <= lowStockThreshold) ||
      (inventoryFilter === "Out" && p.stock === 0);
    const q = inventorySearch.trim().toLowerCase();
    const matchesSearch =
      !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    return matchesFilter && matchesSearch;
  });

  const filteredCustomers = customersList.filter((c) => {
    const q = customerSearch.trim().toLowerCase();
    return (
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.location.toLowerCase().includes(q)
    );
  });

  const filteredTransactions = orders.filter((o) => {
    const matchesMethod = txMethodFilter === "All" || o.paymentMethod === txMethodFilter;
    const q = txSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      o.id.toLowerCase().includes(q) ||
      `${o.address.firstName} ${o.address.lastName}`.toLowerCase().includes(q) ||
      o.address.email.toLowerCase().includes(q);
    return matchesMethod && matchesSearch;
  });

  const downloadCsv = (filename: string, rows: string[][]) => {
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${filename}`);
  };

  // Last 7 days revenue & order count (days are matched by LOCAL date, so today's orders show up today)
  const localDayKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const last7Days = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (6 - idx));
    const key = localDayKey(d);
    const label = d.toLocaleDateString("en-PH", { weekday: "short" });
    const dayOrders = activeOrders.filter(
      (o) => localDayKey(new Date(o.createdAt)) === key
    );
    const revenue = dayOrders.reduce((s, o) => s + o.total, 0);
    return { key, label, count: dayOrders.length, revenue };
  });
  const maxDayRevenue = Math.max(1, ...last7Days.map((d) => d.revenue));
  const sevenDayRevenue = last7Days.reduce((s, d) => s + d.revenue, 0);

  // Order status breakdown
  const statusBreakdown = ORDER_STATUSES.map((status) => {
    const count = orders.filter((o) => o.status === status).length;
    const pct = orders.length > 0 ? Math.round((count / orders.length) * 100) : 0;
    return { status, count, pct };
  });

  // Top selling products & category revenue
  const productMap = new Map(products.map((p) => [p.id, p]));
  const salesByProduct = new Map<
    string,
    { id: string; name: string; image: string; units: number; revenue: number }
  >();
  const revenueByCategory = new Map<string, number>();
  for (const cat of categories) revenueByCategory.set(cat, 0);

  for (const o of activeOrders) {
    for (const item of o.items) {
      const existing = salesByProduct.get(item.productId) ?? {
        id: item.productId,
        name: item.name,
        image: item.image,
        units: 0,
        revenue: 0,
      };
      const lineRev = item.unitPrice * item.quantity;
      existing.units += item.quantity;
      existing.revenue += lineRev;
      salesByProduct.set(item.productId, existing);

      const cat = productMap.get(item.productId)?.category;
      if (cat) {
        revenueByCategory.set(cat, (revenueByCategory.get(cat) ?? 0) + lineRev);
      }
    }
  }
  const topSellingProducts = Array.from(salesByProduct.values())
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
    .slice(0, 5);
  const categoryBreakdown = categories.map((cat) => {
    const rev = revenueByCategory.get(cat) ?? 0;
    const pct = totalRevenue > 0 ? Math.round((rev / totalRevenue) * 100) : 0;
    return { category: cat, revenue: rev, pct };
  });

  const filteredOrders = orders.filter((o) => {
    const matchesStatus = orderFilter === "All" || o.status === orderFilter;
    const q = orderSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      o.id.toLowerCase().includes(q) ||
      `${o.address.firstName} ${o.address.lastName}`.toLowerCase().includes(q) ||
      o.address.email.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const filteredProducts = products.filter((p) => {
    const matchesCat = productCat === "All" || p.category === productCat;
    const q = productSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--green)]">
      {recoveryDialog}
      {/* Top Admin Bar */}
      <div className="border-b border-[var(--line)] bg-[var(--deep)] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[10px] tracking-[0.2em] uppercase text-[#93a99f]">
            Sari School Supplies · Admin
          </p>
          <h1 className="text-2xl font-serif">Store Operations</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {supabase && (
            <span
              title={
                lastSyncedAt ? `Last synced at ${lastSyncedAt}` : "Connecting..."
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] bg-[#183e34] border border-[#325e52] text-[#cfdbd5]"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  liveSynced ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {liveSynced ? "Live Sync" : "Syncing"}
            </span>
          )}
          <span className="text-xs text-[#cfdbd5]">
            {user ? user.email : "Local Demo Mode"}
          </span>
          <a
            href="/"
            className="px-3 py-1.5 text-xs border border-[#587068] rounded hover:bg-[#183e34]"
          >
            Storefront ↗
          </a>
          <button
            onClick={() =>
              supabase ? void fetchAdminData() : loadLocalDemoData()
            }
            className="px-3 py-1.5 text-xs border border-[#587068] rounded hover:bg-[#183e34]"
          >
            Refresh
          </button>
          {user && (
            <button
              onClick={handleSignOut}
              className="px-3 py-1.5 text-xs bg-[var(--terra)] text-white rounded"
            >
              Sign out
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-[var(--line)] bg-white px-6 flex gap-6 overflow-x-auto">
        {(
          [
            ["overview", "Overview"],
            ["orders", `Orders (${orders.length})`],
            ["products", `Products (${products.length})`],
            ["inventory", "Inventory"],
            ["suppliers", "Suppliers"],
            ["customers", `Customers (${customersList.length})`],
            ["transactions", `Transactions (${orders.length})`],
            ["reports", "Reports"],
            ["returns", `Returns (${returns.length})`],
            ["settings", "Settings"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`py-3.5 text-xs font-semibold border-b-2 whitespace-nowrap ${
              tab === id
                ? "border-[var(--terra)] text-[var(--terra)]"
                : "border-transparent text-[var(--muted)] hover:text-[var(--green)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <main className="max-w-7xl mx-auto p-6 space-y-6">
        {!supabase && (
          <div className="p-4 bg-[var(--cream)] border border-[var(--line)] rounded text-xs">
            <strong>Local Demo Mode:</strong> <code>.env.local</code> is not configured yet, so this admin view is reading browser-saved orders (<code>paper-orders-v4</code>). Add your Supabase credentials to <code>.env.local</code> to switch to live Supabase Auth &amp; database.
          </div>
        )}
        {dataError && (
          <div className="p-4 bg-white border border-[var(--terra)] rounded text-xs text-[var(--terra)]">
            <strong>Supabase error:</strong> {dataError}
          </div>
        )}
        {loadingData && (
          <p className="text-xs text-[var(--muted)]">Loading store data...</p>
        )}

        {tab === "overview" && (
          <div className="space-y-6">
            {/* Quick Actions & Store Health Bar */}
            <div className="p-4 bg-white border border-[var(--line)] rounded flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  Admin Dashboard
                </p>
                <p className="text-sm font-semibold">
                  {pendingOrders > 0
                    ? `${pendingOrders} order${pendingOrders === 1 ? "" : "s"} waiting for fulfillment`
                    : "All orders are caught up"}{" "}
                  · {lowStockProducts.length} low-stock item
                  {lowStockProducts.length === 1 ? "" : "s"}
                  {lastSyncedAt ? ` · Synced ${lastSyncedAt}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => {
                    setTab("products");
                    setShowAddProduct(true);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-[var(--green)] text-white rounded hover:opacity-90"
                >
                  + Add Product
                </button>
                <button
                  onClick={() => {
                    setTab("orders");
                    setOrderFilter("To Pay");
                  }}
                  className="px-3 py-1.5 text-xs font-semibold border border-[var(--line)] rounded bg-[var(--paper)] hover:bg-[var(--cream)]"
                >
                  Pending Orders ({pendingOrders})
                </button>
                <button
                  onClick={() => setTab("returns")}
                  className="px-3 py-1.5 text-xs font-semibold border border-[var(--line)] rounded bg-[var(--paper)] hover:bg-[var(--cream)]"
                >
                  Open Returns ({openReturns})
                </button>
              </div>
            </div>

            {/* Primary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 bg-white border border-[var(--line)] rounded">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                    Gross Revenue
                  </p>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--sage)]">
                    7d: {peso(sevenDayRevenue)}
                  </span>
                </div>
                <p className="text-3xl font-serif mt-2">{peso(totalRevenue)}</p>
                <p className="text-xs text-[var(--muted)] mt-1">
                  Avg. order {peso(avgOrderValue)} · {completedOrders} completed
                </p>
              </div>

              <div className="p-5 bg-white border border-[var(--line)] rounded">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                    Total Orders
                  </p>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--cream)]">
                    {pendingOrders} pending
                  </span>
                </div>
                <p className="text-3xl font-serif mt-2">{orders.length}</p>
                <p className="text-xs text-[var(--muted)] mt-1">
                  {activeOrders.length} active ·{" "}
                  {orders.length - activeOrders.length} cancelled
                </p>
              </div>

              <div className="p-5 bg-white border border-[var(--line)] rounded">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                    Inventory &amp; SKUs
                  </p>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full ${
                      lowStockProducts.length > 0
                        ? "bg-[#f8e7e2] text-[var(--terra)]"
                        : "bg-[var(--sage)]"
                    }`}
                  >
                    {lowStockProducts.length} low stock
                  </span>
                </div>
                <p className="text-3xl font-serif mt-2">{products.length}</p>
                <p className="text-xs text-[var(--muted)] mt-1">
                  {totalUnitsInStock} units in stock · {outOfStockCount} out of stock
                </p>
              </div>

              <div className="p-5 bg-white border border-[var(--line)] rounded">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                    Customers &amp; Returns
                  </p>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--cream)]">
                    {openReturns} open
                  </span>
                </div>
                <p className="text-3xl font-serif mt-2">{uniqueCustomers}</p>
                <p className="text-xs text-[var(--muted)] mt-1">
                  Unique buyers · {returns.length} total return requests
                </p>
              </div>
            </div>

            {/* Sales trend line chart */}
            <SalesTrend orders={orders} />

            {/* Sales dashboard with filters and year-to-month drill-down */}
            <SalesAnalytics orders={orders} />

            {/* Analytics Row: 7-Day Sales Chart + Pipeline & Category Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 p-5 bg-white border border-[var(--line)] rounded space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-serif">7-Day Sales Overview</h2>
                    <p className="text-xs text-[var(--muted)]">
                      Daily revenue &amp; order volume over the past 7 days
                    </p>
                  </div>
                  <strong className="text-sm">{peso(sevenDayRevenue)}</strong>
                </div>

                <div className="grid grid-cols-7 gap-3 items-end h-44 pt-4 border-t border-[var(--line)]">
                  {last7Days.map((day) => {
                    const heightPct =
                      day.revenue > 0
                        ? Math.max(12, Math.round((day.revenue / maxDayRevenue) * 100))
                        : 4;
                    return (
                      <div
                        key={day.key}
                        className="flex flex-col items-center justify-end h-full gap-1.5"
                      >
                        <span className="text-[10px] text-[var(--muted)]">
                          {day.revenue > 0 ? peso(day.revenue) : "—"}
                        </span>
                        <div className="w-full max-w-[38px] flex-1 flex items-end">
                          <div
                            title={`${day.key}: ${peso(day.revenue)} (${day.count} orders)`}
                            style={{ height: `${heightPct}%` }}
                            className={`w-full rounded-t transition-all ${
                              day.revenue > 0
                                ? "bg-[var(--green)] hover:bg-[var(--terra)]"
                                : "bg-[var(--line)]"
                            }`}
                          />
                        </div>
                        <div className="text-center">
                          <p className="text-[11px] font-semibold">{day.label}</p>
                          <p className="text-[10px] text-[var(--muted)]">
                            {day.count} {day.count === 1 ? "ord" : "ords"}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-5 bg-white border border-[var(--line)] rounded space-y-5">
                <div>
                  <h2 className="text-xl font-serif">Order Pipeline</h2>
                  <p className="text-xs text-[var(--muted)]">
                    Current status distribution
                  </p>
                </div>
                <div className="space-y-2.5">
                  {statusBreakdown.map((row) => (
                    <div key={row.status} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span>{row.status}</span>
                        <span className="text-[var(--muted)]">
                          {row.count} ({row.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 bg-[var(--paper)] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[var(--green)] rounded-full"
                          style={{ width: `${row.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-[var(--line)] space-y-2">
                  <p className="text-xs font-semibold">Sales by Category</p>
                  {categoryBreakdown.map((c) => (
                    <div
                      key={c.category}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="text-[var(--muted)]">{c.category}</span>
                      <span>
                        <strong>{peso(c.revenue)}</strong> ({c.pct}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Operational Tables Row: Recent Orders, Top Selling Products, Low Stock Alerts */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 p-5 bg-white border border-[var(--line)] rounded space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-serif">Recent Orders</h2>
                  <button
                    onClick={() => {
                      setOrderFilter("All");
                      setTab("orders");
                    }}
                    className="text-xs text-[var(--terra)] font-semibold"
                  >
                    View all →
                  </button>
                </div>
                <div className="divide-y divide-[var(--line)]">
                  {orders.slice(0, 6).map((o) => (
                    <div
                      key={o.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <strong>{o.id}</strong>{" "}
                        <span className="text-[var(--muted)]">
                          · {o.address.firstName} {o.address.lastName} ·{" "}
                          {o.items.reduce((s, i) => s + i.quantity, 0)} item(s)
                        </span>
                        <p className="text-[11px] text-[var(--muted)]">
                          {new Date(o.createdAt).toLocaleString("en-PH")} ·{" "}
                          {o.paymentMethod}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <select
                          value={o.status}
                          onChange={(e) =>
                            void updateOrderStatus(
                              o.id,
                              e.target.value as OrderStatus
                            )
                          }
                          className="px-2 py-1 border border-[var(--line)] rounded bg-[var(--paper)] text-[11px] font-semibold"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        <strong className="min-w-[70px] text-right">
                          {peso(o.total)}
                        </strong>
                      </div>
                    </div>
                  ))}
                </div>
                {orders.length === 0 && (
                  <p className="text-xs text-[var(--muted)]">
                    No orders yet. Orders placed in the storefront will sync here automatically.
                  </p>
                )}
              </div>

              <div className="space-y-6">
                <div className="p-5 bg-white border border-[var(--line)] rounded space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-serif">Top Selling</h2>
                    <button
                      onClick={() => setTab("products")}
                      className="text-xs text-[var(--terra)] font-semibold"
                    >
                      Catalog →
                    </button>
                  </div>
                  {topSellingProducts.map((item, idx) => (
                    <div
                      key={item.id}
                      className="py-2 border-t border-[var(--line)] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">
                          {idx + 1}. {item.name}
                        </p>
                        <p className="text-[11px] text-[var(--muted)]">
                          {item.units} unit{item.units === 1 ? "" : "s"} sold
                        </p>
                      </div>
                      <strong>{peso(item.revenue)}</strong>
                    </div>
                  ))}
                  {topSellingProducts.length === 0 && (
                    <p className="text-xs text-[var(--muted)]">
                      Sales rankings appear once orders are placed.
                    </p>
                  )}
                </div>

                <div className="p-5 bg-white border border-[var(--line)] rounded space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-serif">Low Stock Alerts</h2>
                    <button
                      onClick={() => setTab("products")}
                      className="text-xs text-[var(--terra)] font-semibold"
                    >
                      Manage →
                    </button>
                  </div>
                  {lowStockProducts.slice(0, 6).map((p) => (
                    <div
                      key={p.id}
                      className="py-2 border-t border-[var(--line)] flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate">{p.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <strong
                          className={
                            p.stock === 0
                              ? "text-[var(--terra)]"
                              : "text-[var(--green)]"
                          }
                        >
                          {p.stock} left
                        </strong>
                        <button
                          onClick={() =>
                            void updateProductField(p.id, { stock: p.stock + 10 })
                          }
                          className="px-2 py-0.5 text-[11px] border border-[var(--line)] rounded hover:bg-[var(--sage)]"
                          title="Add 10 units to stock"
                        >
                          +10
                        </button>
                      </div>
                    </div>
                  ))}
                  {lowStockProducts.length === 0 && (
                    <p className="text-xs text-[var(--muted)]">
                      All products have healthy stock.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "orders" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap gap-1.5">
                {["All", ...ORDER_STATUSES].map((s) => (
                  <button
                    key={s}
                    onClick={() => setOrderFilter(s)}
                    className={`px-3 py-1.5 rounded-full text-xs border ${
                      orderFilter === s
                        ? "bg-[var(--green)] text-white border-[var(--green)]"
                        : "bg-white border-[var(--line)]"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <input
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search order ID, customer, email..."
                className="ml-auto px-3 py-1.5 text-xs border border-[var(--line)] rounded bg-white w-64"
              />
            </div>

            <div className="bg-white border border-[var(--line)] rounded divide-y divide-[var(--line)]">
              {filteredOrders.map((o) => {
                const expanded = expandedOrderId === o.id;
                return (
                  <div key={o.id} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
                      <div>
                        <strong className="text-sm">{o.id}</strong>
                        <p className="text-[var(--muted)]">
                          {o.address.firstName} {o.address.lastName} ·{" "}
                          {o.address.email} ·{" "}
                          {new Date(o.createdAt).toLocaleString("en-PH")}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <strong className="text-sm">{peso(o.total)}</strong>
                        <select
                          value={o.status}
                          onChange={(e) =>
                            void updateOrderStatus(
                              o.id,
                              e.target.value as OrderStatus
                            )
                          }
                          className="p-1.5 border border-[var(--line)] rounded bg-[var(--paper)] text-xs font-semibold"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() =>
                            setExpandedOrderId(expanded ? null : o.id)
                          }
                          className="text-xs underline text-[var(--muted)]"
                        >
                          {expanded ? "Hide" : "Details"}
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="pt-3 border-t border-[var(--line)] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <p className="font-semibold mb-1">Items</p>
                          <ul className="space-y-1 text-[var(--muted)]">
                            {o.items.map((item, idx) => (
                              <li key={`${item.productId}-${idx}`}>
                                {item.name} × {item.quantity} ({peso(item.unitPrice)})
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold mb-1">Delivery & Payment</p>
                          <p className="text-[var(--muted)]">
                            {o.address.street}, {o.address.city},{" "}
                            {o.address.province} {o.address.postal}
                            <br />
                            Phone: {o.address.phone}
                            <br />
                            {o.shippingMethod} · {o.paymentMethod} (
                            {o.paymentStatus})
                          </p>
                        </div>
                        {o.cancelReason && (
                          <div className="md:col-span-2">
                            <p className="font-semibold mb-1">Reason for cancellation</p>
                            <p className="text-[var(--muted)]">{o.cancelReason}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredOrders.length === 0 && (
                <p className="p-6 text-xs text-[var(--muted)] text-center">
                  No matching orders found.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === "products" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={productCat}
                onChange={(e) => setProductCat(e.target.value)}
                className="px-3 py-1.5 text-xs border border-[var(--line)] rounded bg-white"
              >
                <option value="All">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search products..."
                className="px-3 py-1.5 text-xs border border-[var(--line)] rounded bg-white w-64"
              />
              <button
                onClick={() => setShowAddProduct((v) => !v)}
                className="primary ml-auto"
              >
                {showAddProduct ? "Close form" : "+ Add product"}
              </button>
            </div>

            {showAddProduct && (
              <form
                onSubmit={createProduct}
                className="p-5 bg-white border border-[var(--line)] rounded grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
              >
                <label className="space-y-1">
                  <span className="font-semibold">Name *</span>
                  <input
                    name="name"
                    required
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Slug ID (optional)</span>
                  <input
                    name="id"
                    placeholder="auto-generated"
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Category *</span>
                  <select
                    name="category"
                    required
                    className="w-full p-2 border border-[var(--line)] rounded bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Price (PHP) *</span>
                  <input
                    name="price"
                    type="number"
                    min={0}
                    required
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Stock *</span>
                  <input
                    name="stock"
                    type="number"
                    min={0}
                    required
                    defaultValue={25}
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Image path</span>
                  <input
                    name="image"
                    defaultValue="/products/spiral-notebook.webp"
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="space-y-1 md:col-span-2">
                  <span className="font-semibold">Description *</span>
                  <input
                    name="description"
                    required
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Badge (optional)</span>
                  <input
                    name="badge"
                    placeholder="New / Best seller"
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="space-y-1 md:col-span-2">
                  <span className="font-semibold">
                    Details (comma-separated)
                  </span>
                  <input
                    name="details"
                    placeholder="A5 size, 80 gsm, 100 sheets"
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="flex items-center gap-2 pt-5">
                  <input type="checkbox" name="featured" />
                  <span className="font-semibold">Featured</span>
                </label>
                <div className="md:col-span-3">
                  <button type="submit" className="primary">
                    Save product
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white border border-[var(--line)] rounded overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--paper)] border-b border-[var(--line)] text-[var(--muted)] uppercase">
                  <tr>
                    <th className="p-3">Product</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Price</th>
                    <th className="p-3">Stock</th>
                    <th className="p-3">Featured</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filteredProducts.map((p) => (
                    <tr key={p.id}>
                      <td className="p-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={p.image}
                            alt={p.name}
                            className="w-9 h-9 rounded object-cover"
                          />
                          <div>
                            <strong>{p.name}</strong>
                            <div className="text-[11px] text-[var(--muted)]">
                              {p.id}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">{p.category}</td>
                      <td className="p-3">
                        <input
                          type="number"
                          min={0}
                          defaultValue={p.price}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val !== p.price && val >= 0) {
                              void updateProductField(p.id, { price: val });
                            }
                          }}
                          className="w-20 p-1 border border-[var(--line)] rounded"
                        />
                      </td>
                      <td className="p-3">
                        <input
                          type="number"
                          min={0}
                          defaultValue={p.stock}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val !== p.stock && val >= 0) {
                              void updateProductField(p.id, { stock: val });
                            }
                          }}
                          className="w-20 p-1 border border-[var(--line)] rounded"
                        />
                      </td>
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={Boolean(p.featured)}
                          onChange={(e) =>
                            void updateProductField(p.id, {
                              featured: e.target.checked,
                            })
                          }
                        />
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => void deleteProduct(p.id)}
                          className="text-[var(--terra)] hover:underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "returns" && (
          <div className="space-y-4">
          <div className="bg-white border border-[var(--line)] rounded divide-y divide-[var(--line)]">
            {returns.map((r) => (
              <div
                key={r.id}
                className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div>
                  <strong className="text-sm">{r.id}</strong>{" "}
                  <span className="text-[var(--muted)]">
                    · Order {r.orderId} · {r.reason}
                  </span>
                  <p className="text-[var(--muted)] mt-1">{r.description}</p>
                </div>
                <select
                  value={r.status}
                  onChange={(e) =>
                    void updateReturnStatus(
                      r.id,
                      e.target.value as ReturnRequest["status"]
                    )
                  }
                  className="p-1.5 border border-[var(--line)] rounded bg-[var(--paper)] text-xs font-semibold"
                >
                  {RETURN_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {returns.length === 0 && (
              <p className="p-6 text-xs text-[var(--muted)] text-center">
                No return requests yet.
              </p>
            )}
          </div>

          {refundOrdersNoRequest.length > 0 && (
            <div className="bg-white border border-[var(--line)] rounded">
              <div className="p-4 border-b border-[var(--line)] text-xs">
                <strong className="text-sm">
                  Orders marked Return/Refund without request details ({refundOrdersNoRequest.length})
                </strong>
                <p className="text-[var(--muted)] mt-1">
                  These orders have the Return/Refund status, but no matching return request was found in Supabase.
                  You can still change their status here.
                </p>
              </div>
              <div className="divide-y divide-[var(--line)]">
                {refundOrdersNoRequest.slice(0, 50).map((o) => (
                  <div
                    key={o.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <strong className="text-sm">{o.id}</strong>
                      <span className="text-[var(--muted)]">
                        {" "}· {o.address.firstName} {o.address.lastName} ·{" "}
                        {new Date(o.createdAt).toLocaleDateString("en-PH")}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <strong>{peso(o.total)}</strong>
                      <select
                        value={o.status}
                        onChange={(e) =>
                          void updateOrderStatus(o.id, e.target.value as OrderStatus)
                        }
                        className="p-1.5 border border-[var(--line)] rounded bg-[var(--paper)] text-xs font-semibold"
                      >
                        {ORDER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
              {refundOrdersNoRequest.length > 50 && (
                <p className="p-3 text-[11px] text-[var(--muted)] text-center border-t border-[var(--line)]">
                  Showing the first 50 of {refundOrdersNoRequest.length}.
                </p>
              )}
            </div>
          )}
          </div>
        )}

        {tab === "inventory" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 bg-white border border-[var(--line)] rounded">
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Total SKUs</p>
                <p className="text-2xl font-serif mt-1">{products.length}</p>
              </div>
              <div className="p-4 bg-white border border-[var(--line)] rounded">
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Total Units</p>
                <p className="text-2xl font-serif mt-1">{totalUnitsInStock}</p>
              </div>
              <div className="p-4 bg-white border border-[var(--line)] rounded">
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Inventory Value</p>
                <p className="text-2xl font-serif mt-1">{peso(totalInventoryValue)}</p>
              </div>
              <div className="p-4 bg-white border border-[var(--line)] rounded">
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Low / Out of Stock</p>
                <p className="text-2xl font-serif mt-1 text-[var(--terra)]">
                  {lowStockProducts.length} ({outOfStockCount} out)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(["All", "Healthy", "Low", "Out"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setInventoryFilter(f)}
                  className={`px-3 py-1.5 rounded-full text-xs border ${
                    inventoryFilter === f
                      ? "bg-[var(--green)] text-white border-[var(--green)]"
                      : "bg-white border-[var(--line)]"
                  }`}
                >
                  {f === "All"
                    ? "All Stock"
                    : f === "Healthy"
                    ? `Healthy (>${lowStockThreshold})`
                    : f === "Low"
                    ? `Low (1–${lowStockThreshold})`
                    : "Out of Stock (0)"}
                </button>
              ))}
              <input
                value={inventorySearch}
                onChange={(e) => setInventorySearch(e.target.value)}
                placeholder="Search SKU, product, category..."
                className="ml-auto px-3 py-1.5 text-xs border border-[var(--line)] rounded bg-white w-64"
              />
            </div>

            <div className="bg-white border border-[var(--line)] rounded overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--paper)] border-b border-[var(--line)]">
                  <tr>
                    <th className="p-3">Product</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Stock</th>
                    <th className="p-3">Stock Value</th>
                    <th className="p-3">Quick Restock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filteredInventory.map((p) => {
                    const statusLabel =
                      p.stock === 0
                        ? "Out of stock"
                        : p.stock <= lowStockThreshold
                        ? "Low stock"
                        : "In stock";
                    const badgeClass =
                      p.stock === 0
                        ? "bg-[#f8e7e2] text-[var(--terra)]"
                        : p.stock <= lowStockThreshold
                        ? "bg-[var(--cream)] text-[var(--green)]"
                        : "bg-[var(--sage)] text-[var(--green)]";
                    return (
                      <tr key={p.id}>
                        <td className="p-3">
                          <strong>{p.name}</strong>
                          <p className="text-[11px] text-[var(--muted)]">{p.id}</p>
                        </td>
                        <td className="p-3">{p.category}</td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] ${badgeClass}`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td className="p-3">
                          <input
                            type="number"
                            min={0}
                            defaultValue={p.stock}
                            key={`inv-${p.id}-${p.stock}`}
                            onBlur={(e) => {
                              const val = Math.max(0, Number(e.target.value));
                              if (val !== p.stock) void updateProductField(p.id, { stock: val });
                            }}
                            className="w-20 p-1 border border-[var(--line)] rounded"
                          />
                        </td>
                        <td className="p-3 font-semibold">{peso(p.price * p.stock)}</td>
                        <td className="p-3 flex gap-1.5">
                          <button
                            onClick={() => void updateProductField(p.id, { stock: p.stock + 5 })}
                            className="px-2 py-1 border border-[var(--line)] rounded hover:bg-[var(--sage)]"
                          >
                            +5
                          </button>
                          <button
                            onClick={() => void updateProductField(p.id, { stock: p.stock + 10 })}
                            className="px-2 py-1 border border-[var(--line)] rounded hover:bg-[var(--sage)]"
                          >
                            +10
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredInventory.length === 0 && (
                <p className="p-6 text-xs text-[var(--muted)] text-center">
                  No inventory items match this filter.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === "suppliers" && <SupplierProfiles supabase={supabase} />}

        {tab === "customers" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-serif">Customer Directory</h2>
                <p className="text-xs text-[var(--muted)]">
                  Buyers aggregated from placed orders ({customersList.length} total)
                </p>
              </div>
              <input
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search customer name, email, city..."
                className="px-3 py-1.5 text-xs border border-[var(--line)] rounded bg-white w-64"
              />
            </div>

            <div className="bg-white border border-[var(--line)] rounded overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--paper)] border-b border-[var(--line)]">
                  <tr>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Phone</th>
                    <th className="p-3">Location</th>
                    <th className="p-3">Orders</th>
                    <th className="p-3">Total Spent</th>
                    <th className="p-3">Last Order</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filteredCustomers.map((c) => (
                    <tr key={c.key}>
                      <td className="p-3">
                        <strong>{c.name}</strong>
                        <p className="text-[11px] text-[var(--muted)]">{c.email}</p>
                      </td>
                      <td className="p-3">{c.phone}</td>
                      <td className="p-3">{c.location}</td>
                      <td className="p-3 font-semibold">{c.ordersCount}</td>
                      <td className="p-3 font-semibold">{peso(c.totalSpent)}</td>
                      <td className="p-3 text-[var(--muted)]">
                        {new Date(c.lastOrderAt).toLocaleDateString("en-PH")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredCustomers.length === 0 && (
                <p className="p-6 text-xs text-[var(--muted)] text-center">
                  No customers found yet. Customers appear once orders are placed.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === "transactions" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 bg-white border border-[var(--line)] rounded">
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  Gross Transactions
                </p>
                <p className="text-2xl font-serif mt-1">{peso(totalRevenue)}</p>
              </div>
              <div className="p-4 bg-white border border-[var(--line)] rounded">
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  Shipping Collected
                </p>
                <p className="text-2xl font-serif mt-1">
                  {peso(activeOrders.reduce((s, o) => s + o.shippingFee, 0))}
                </p>
              </div>
              <div className="p-4 bg-white border border-[var(--line)] rounded">
                <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  Promo Discounts
                </p>
                <p className="text-2xl font-serif mt-1">
                  {peso(activeOrders.reduce((s, o) => s + o.discount, 0))}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={txMethodFilter}
                onChange={(e) => setTxMethodFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-[var(--line)] rounded bg-white"
              >
                <option value="All">All payment methods</option>
                <option value="Cash on delivery">Cash on delivery</option>
                <option value="GCash — demo only">GCash — demo only</option>
                <option value="Credit / debit card — demo only">Credit / debit card — demo only</option>
              </select>
              <input
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Search order ID, customer, email..."
                className="ml-auto px-3 py-1.5 text-xs border border-[var(--line)] rounded bg-white w-64"
              />
            </div>

            <div className="bg-white border border-[var(--line)] rounded overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--paper)] border-b border-[var(--line)]">
                  <tr>
                    <th className="p-3">Order / Ref</th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Payment Method</th>
                    <th className="p-3">Payment</th>
                    <th className="p-3">Order Status</th>
                    <th className="p-3">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filteredTransactions.map((o) => (
                    <tr key={o.id}>
                      <td className="p-3 font-semibold">{o.id}</td>
                      <td className="p-3 text-[var(--muted)]">
                        {new Date(o.createdAt).toLocaleString("en-PH")}
                      </td>
                      <td className="p-3">
                        {o.address.firstName} {o.address.lastName}
                      </td>
                      <td className="p-3">{o.paymentMethod}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--paper)] border border-[var(--line)] text-[11px]">
                          {o.paymentStatus}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--sage)] text-[11px]">
                          {o.status}
                        </span>
                      </td>
                      <td className="p-3 font-semibold">{peso(o.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredTransactions.length === 0 && (
                <p className="p-6 text-xs text-[var(--muted)] text-center">
                  No transactions match this filter.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === "reports" && (
          <div className="space-y-6">
            <div className="p-5 bg-white border border-[var(--line)] rounded flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-serif">Store Reports &amp; Exports</h2>
                <p className="text-xs text-[var(--muted)]">
                  Download CSV reports or review category, payment, and product performance.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() =>
                    downloadCsv("orders-report.csv", [
                      ["Order ID", "Date", "Customer", "Email", "Status", "Payment", "Subtotal", "Shipping", "Discount", "Total"],
                      ...orders.map((o) => [
                        o.id,
                        o.createdAt,
                        `${o.address.firstName} ${o.address.lastName}`.trim(),
                        o.address.email,
                        o.status,
                        o.paymentMethod,
                        String(o.subtotal),
                        String(o.shippingFee),
                        String(o.discount),
                        String(o.total),
                      ]),
                    ])
                  }
                  className="px-3 py-1.5 text-xs font-semibold bg-[var(--green)] text-white rounded"
                >
                  Export Orders CSV
                </button>
                <button
                  onClick={() =>
                    downloadCsv("inventory-report.csv", [
                      ["ID", "Name", "Category", "Price", "Stock", "Stock Value"],
                      ...products.map((p) => [
                        p.id,
                        p.name,
                        p.category,
                        String(p.price),
                        String(p.stock),
                        String(p.price * p.stock),
                      ]),
                    ])
                  }
                  className="px-3 py-1.5 text-xs font-semibold border border-[var(--line)] rounded bg-[var(--paper)]"
                >
                  Export Inventory CSV
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-5 bg-white border border-[var(--line)] rounded space-y-3">
                <h3 className="text-lg font-serif">Sales by Category</h3>
                <div className="divide-y divide-[var(--line)] text-xs">
                  {categoryBreakdown.map((c) => (
                    <div key={c.category} className="py-2.5 flex items-center justify-between">
                      <span>{c.category}</span>
                      <span>
                        <strong>{peso(c.revenue)}</strong>{" "}
                        <span className="text-[var(--muted)]">({c.pct}%)</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-5 bg-white border border-[var(--line)] rounded space-y-3">
                <h3 className="text-lg font-serif">Payment &amp; Shipping Mix</h3>
                <div className="divide-y divide-[var(--line)] text-xs">
                  {(["Cash on delivery", "GCash — demo only", "Credit / debit card — demo only"] as const).map(
                    (method) => {
                      const matching = activeOrders.filter((o) => o.paymentMethod === method);
                      const sum = matching.reduce((s, o) => s + o.total, 0);
                      return (
                        <div key={method} className="py-2.5 flex items-center justify-between">
                          <span>{method}</span>
                          <span>
                            <strong>{peso(sum)}</strong>{" "}
                            <span className="text-[var(--muted)]">({matching.length} orders)</span>
                          </span>
                        </div>
                      );
                    }
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "settings" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                notify("Store settings updated for this session");
              }}
              className="p-5 bg-white border border-[var(--line)] rounded space-y-4 text-xs"
            >
              <div>
                <h2 className="text-xl font-serif">Store Settings</h2>
                <p className="text-[var(--muted)]">
                  General store preferences and inventory alert thresholds
                </p>
              </div>
              <label className="block space-y-1">
                <span className="font-semibold">Store Name</span>
                <input
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="w-full p-2 border border-[var(--line)] rounded"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold">Support Email</span>
                <input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  className="w-full p-2 border border-[var(--line)] rounded"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-semibold">Free Shipping Min (₱)</span>
                  <input
                    type="number"
                    min={0}
                    value={freeShippingMin}
                    onChange={(e) => setFreeShippingMin(Number(e.target.value))}
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold">Low Stock Threshold</span>
                  <input
                    type="number"
                    min={1}
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(Math.max(1, Number(e.target.value)))}
                    className="w-full p-2 border border-[var(--line)] rounded"
                  />
                </label>
              </div>
              <button type="submit" className="primary">
                Save settings
              </button>
            </form>

            <div className="p-5 bg-white border border-[var(--line)] rounded space-y-4 text-xs">
              <div>
                <h2 className="text-xl font-serif">System &amp; Supabase Sync</h2>
                <p className="text-[var(--muted)]">
                  Connection, admin identity, and active promo codes
                </p>
              </div>
              <div className="divide-y divide-[var(--line)]">
                <div className="py-2.5 flex justify-between">
                  <span className="text-[var(--muted)]">Admin Account</span>
                  <strong>{user?.email ?? "Local Demo Mode"}</strong>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-[var(--muted)]">Supabase Realtime</span>
                  <strong>{liveSynced ? "Connected (Live)" : supabase ? "Connecting" : "Disabled"}</strong>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-[var(--muted)]">Last Synced</span>
                  <strong>{lastSyncedAt ?? "Not synced yet"}</strong>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-[var(--muted)]">Active Promo Codes</span>
                  <strong>WELCOME10, SARI10, SCHOOL20</strong>
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => (supabase ? void fetchAdminData() : loadLocalDemoData())}
                  className="px-3 py-1.5 border border-[var(--line)] rounded bg-[var(--paper)] font-semibold"
                >
                  Sync Now
                </button>
                <a
                  href="/"
                  className="px-3 py-1.5 border border-[var(--line)] rounded bg-[var(--paper)] font-semibold"
                >
                  Open Storefront ↗
                </a>
              </div>
            </div>
          </div>
        )}
      </main>

      {toast && <div className="toast">✓ {toast}</div>}
    </div>
  );
}
