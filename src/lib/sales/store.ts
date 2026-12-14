import type { SupabaseClient } from "@supabase/supabase-js";
import type { SaleRow } from "./import";
import { buildSalesView, salesWindowStart, type DailySale, type SalesView } from "./view";

const CHUNK = 500;

// Yalnız service rolüyle (istemcinin sales_rows yazma yetkisi yok). Çakışan özet atlanır; dönen = yeni eklenen sayısı.
export async function insertSales(admin: SupabaseClient, workspaceId: string, rows: SaleRow[]): Promise<number> {
  let inserted = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { data, error } = await admin
      .from("sales_rows")
      .upsert(rows.slice(i, i + CHUNK).map((r) => ({ ...r, workspace_id: workspaceId })), { onConflict: "workspace_id,satir_ozeti", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(error.message);
    inserted += data?.length ?? 0;
  }
  return inserted;
}

// RLS istemcisiyle (yalnız üyesi olunan workspace). Hiç satış yoksa null: kutu boş durumda.
export async function loadSalesView(supabase: SupabaseClient, workspaceId: string, now: Date = new Date()): Promise<SalesView | null> {
  const { count } = await supabase.from("sales_rows").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
  if (!count) return null;
  const { data } = await supabase.rpc("sales_daily", { p_workspace: workspaceId, p_since: salesWindowStart(now) });
  return buildSalesView(count, (data ?? []) as DailySale[], now);
}
