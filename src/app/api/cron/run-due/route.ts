import { timingSafeEqual } from "node:crypto";
import { runCompetitorFetch, type DueCompetitor } from "@/lib/competitors/service";
import { runDueContent } from "@/lib/content/due";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const BATCH = 20;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

// pg_cron (pg_net) her 15 dakikada çağırır: vadesi gelen rakipleri (competitor_fetch) ve kendi içerik bağlantılarını (own_content_fetch) çeker.
async function handle(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data: due, error } = await admin
    .from("competitors")
    .select("id, workspace_id, username, frequency, attempts")
    .lte("next_run_at", new Date().toISOString())
    .neq("status", "running")
    .neq("status", "paused")
    .order("next_run_at")
    .limit(BATCH);
  if (error) return Response.json({ error: "Could not load due competitors" }, { status: 500 });

  let ok = 0;
  let failed = 0;
  let skipped = 0;
  for (const c of (due ?? []) as DueCompetitor[]) {
    let res;
    try {
      res = await runCompetitorFetch(admin, c);
    } catch {
      // Tek rakibin beklenmedik hatası turu düşürmesin: kilidi bırak, 1 saat sonra yeniden dene.
      await admin
        .from("competitors")
        .update({ status: "error", locked_at: null, last_error: "failed", next_run_at: new Date(Date.now() + 60 * 60_000).toISOString() })
        .eq("id", c.id);
      failed++;
      continue;
    }
    if (res.ok) ok++;
    else if (res.code === "busy") skipped++;
    else failed++;
  }
  const competitors = { due: due?.length ?? 0, ok, failed, skipped };

  const content = await runDueContent(admin);
  if (!content) return Response.json({ error: "Could not load due connections" }, { status: 500 });
  // Üst düzey due/ok/failed/skipped rakip sayılarıdır (eski istemciler/e2e için aynı kalır).
  return Response.json({ ...competitors, competitors, content });
}

export const POST = handle;
export const GET = handle;
