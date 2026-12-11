import { useEffect, useState, useCallback } from 'react';
import { supabase } from './supabaseClient';

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  rating: number;
  reviews: number;
  image: string;
  description: string;
  details: string[];
  badge: string | null;
  featured: boolean;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface Order {
  id: string;
  customer_name: string;
  customer_contact: string | null;
  items: OrderItem[];
  total: number;
  status: string;
  created_at: string;
}

export function useStoreSync() {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);

    const [productsRes, ordersRes] = await Promise.all([
      supabase.from('products').select('*').order('name', { ascending: true }),
      supabase.from('orders').select('*').order('created_at', { ascending: false }),
    ]);

    if (productsRes.error) {
      setError(productsRes.error.message);
    } else if (productsRes.data) {
      setProducts(productsRes.data as Product[]);
    }

    if (ordersRes.error) {
      setError((prev) => prev ?? ordersRes.error.message);
    } else if (ordersRes.data) {
      setOrders(ordersRes.data as Order[]);
    }

    setLoading(false);
  }, []);

  async function submitOrder(payload: {
    customer_name: string;
    customer_contact?: string;
    items: OrderItem[];
  }) {
    setError(null);
    const total = payload.items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );

    const { data, error: insertError } = await supabase
      .from('orders')
      .insert({
        customer_name: payload.customer_name,
        customer_contact: payload.customer_contact ?? null,
        items: payload.items,
        total,
        status: 'pending',
      })
      .select()
      .single();

    if (insertError) {
      setError(insertError.message);
      return null;
    }

    for (const item of payload.items) {
      const { error: rpcError } = await supabase.rpc('decrement_product_stock', {
        p_product_id: item.productId,
        p_quantity: item.quantity,
      });
      if (rpcError) {
        setError(rpcError.message);
      }
    }

    await fetchAll();
    return data as Order;
  }

  async function cancelOrder(order: Order) {
    setError(null);

    if (order.status !== 'pending') {
      setError('Only pending orders can be cancelled.');
      return false;
    }

    const { error: updateError } = await supabase
      .from('orders')
      .update({ status: 'cancelled' })
      .eq('id', order.id)
      .eq('status', 'pending');

    if (updateError) {
      setError(updateError.message);
      return false;
    }

    for (const item of order.items) {
      const { error: rpcError } = await supabase.rpc('restore_product_stock', {
        p_product_id: item.productId,
        p_quantity: item.quantity,
      });
      if (rpcError) {
        setError(rpcError.message);
      }
    }

    await fetchAll();
    return true;
  }

  async function updateOrderStatus(orderId: string, status: string) {
    setError(null);
    const { data, error: updateError } = await supabase
      .from('orders')
      .update({ status })
      .eq('id', orderId)
      .select()
      .single();

    if (updateError) {
      setError(updateError.message);
      return;
    }

    if (data) {
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? (data as Order) : o))
      );
    }
  }

  async function updateProduct(productId: string, updates: Partial<Product>) {
    setError(null);
    const { data, error: updateError } = await supabase
      .from('products')
      .update(updates)
      .eq('id', productId)
      .select()
      .single();

    if (updateError) {
      setError(updateError.message);
      return;
    }

    if (data) {
      setProducts((prev) =>
        prev.map((p) => (p.id === productId ? (data as Product) : p))
      );
    }
  }

  useEffect(() => {
    fetchAll();

    const channel = supabase
      .channel('store-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        () => {
          fetchAll();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          fetchAll();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchAll]);

  return {
    products,
    orders,
    loading,
    error,
    fetchAll,
    submitOrder,
    cancelOrder,
    updateOrderStatus,
    updateProduct,
  };
}
