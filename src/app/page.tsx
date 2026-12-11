import Storefront from "@/components/Storefront";
import { products as fallbackProducts, type Product } from "@/data";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mapProductRow } from "@/lib/store-sync";

export const dynamic = "force-dynamic";

export default async function Home() {
  let initialProducts: Product[] = fallbackProducts;

  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .order("created_at", { ascending: true });

      if (!error && data && data.length > 0) {
        initialProducts = data.map((row) =>
          mapProductRow(row as Record<string, unknown>)
        );
      }
    }
  } catch {
    // Fall back to static catalog if Supabase is unreachable or unseeded
  }

  return <Storefront initialProducts={initialProducts} />;
}
