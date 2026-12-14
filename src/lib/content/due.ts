import type { SupabaseClient } from "@supabase/supabase-js";
import { LOCK_TTL_MS } from "@/lib/run-lock";
import { runOwnContentFetch, type DueConnection } from "./service";

export type DueCounts = { due: number; ok: number; failed: number; skipped: number };
const BATCH = 20;

// Vadesi gelen, kopmamış ve kilitli olmayan (ya da kilidi bayatlamış) bağlantıları çeker.
// workspaceId: yalnız testlerde (paylaşılan yerel DB'de başka satırlara dokunmamak için); rota vermez.
export async function runDueContent(admin: SupabaseClient, opts: { workspaceId?: string } = {}): Promise<DueCounts | null> {
  const stale = new Date(Date.now() - LOCK_TTL_MS).toISOString();
  let q = admin
    .from("connections")
    .select("id, workspace_id, attempts, external_account_id, external_profile_id, username, last_run_at")
    .lte("next_run_at", new Date().toISOString())
    .neq("status", "disconnected")
    .or(`locked_at.is.null,locked_at.lt.${stale}`)
    .order("next_run_at")
    .limit(BATCH);
  if (opts.workspaceId) q = q.eq("workspace_id", opts.workspaceId);
  const { data: due, error } = await q;
  if (error) return null;

  const counts: DueCounts = { due: due?.length ?? 0, ok: 0, failed: 0, skipped: 0 };
  for (const c of (due ?? []) as DueConnection[]) {
    const res = await runOwnContentFetch(admin, c);
    if (res.ok) counts.ok++;
    else if (res.code === "busy") counts.skipped++;
    else counts.failed++;
  }
  return counts;
}
