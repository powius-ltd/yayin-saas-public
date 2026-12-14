import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTO_QUEUE_RATIO, AUTO_SWEEP_RATIO, MONTHLY_QUOTA, REQUEST_RATE } from "./config";
import { AnalysisInputError, loadInput, shortcodeOf, type InputErrorCode } from "./input";
import { quotaUsed } from "./quota";
import type { AnalysisSource } from "./types";

export type EnqueueError = InputErrorCode | "auth" | "daily" | "failed";
export type EnqueueResult = { ok: true; jobId: string; existing: boolean } | { ok: false; error: EnqueueError };

// Service rolüyle çağrılır; workspaceId İSTEMCİDEN gelmez (eylem, gönderiyi kullanıcı oturumuyla okuyup alır) ve burada gönderiyle yeniden karşılaştırılır.
export async function enqueueManual(admin: SupabaseClient, args: { source: AnalysisSource; postId: string; workspaceId: string }): Promise<EnqueueResult> {
  let input;
  try {
    input = await loadInput(admin, { source: args.source, postId: args.postId });
  } catch (e) {
    return { ok: false, error: e instanceof AnalysisInputError ? e.code : "failed" };
  }
  if (input.workspaceId !== args.workspaceId) return { ok: false, error: "auth" };

  const find = async () =>
    (await admin.from("analysis_jobs").select("id, status").eq("workspace_id", args.workspaceId).eq("shortcode", input.shortcode).maybeSingle()).data as { id: string; status: string } | null;
  const ex = await find();
  if (ex) {
    // Tekrar istek: sürüyor/hazırsa mevcut iş; başarısız ya da kota/bütçeden atlanmışsa yeniden sıraya (hız sınırıyla).
    if (ex.status !== "failed" && ex.status !== "skipped_quota") return { ok: true, jobId: ex.id, existing: true };
    if (!(await rateOk(admin, args.workspaceId))) return { ok: false, error: "daily" };
    const { error } = await admin.from("analysis_jobs").update({ status: "queued", trigger: "manual", attempts: 0, error: null, locked_at: null, finished_at: null }).eq("id", ex.id);
    return error ? { ok: false, error: "failed" } : { ok: true, jobId: ex.id, existing: false };
  }
  if (!(await rateOk(admin, args.workspaceId))) return { ok: false, error: "daily" };
  const { data, error } = await admin
    .from("analysis_jobs")
    .insert({
      workspace_id: args.workspaceId, source: args.source, shortcode: input.shortcode, format: input.bicim, trigger: "manual",
      ...(args.source === "competitor" ? { competitor_post_id: args.postId } : { content_item_id: args.postId }),
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const again = await find(); // yarış: aynı anda başka istek açtı
    return again ? { ok: true, jobId: again.id, existing: true } : { ok: false, error: "failed" };
  }
  return error || !data ? { ok: false, error: "failed" } : { ok: true, jobId: (data as { id: string }).id, existing: false };
}

async function rateOk(admin: SupabaseClient, ws: string): Promise<boolean> {
  const { data, error } = await admin.rpc("rate_check", { p_ws: ws, p_kind: "analysis_request", p_limit: REQUEST_RATE.limit, p_window: `${REQUEST_RATE.hours} hours` });
  if (error) throw new Error("Could not check rate limit");
  return data === true;
}

type Cand = { id: string; workspace_id: string; permalink: string | null; media_type: string | null };
const COMPETITOR_MEDIA = ["VIDEO", "CAROUSEL_ALBUM"];
const OWN_MEDIA = ["REELS", "VIDEO", "CAROUSEL"];
const SWEEP_LIMIT = 200;

// Süpürme: rakip `is_outlier` + kendi `outlier_ratio ≥ 2` gönderilerden işi olmayanlara `auto` iş açar.
// Workspace başına yalnız %80 kotanın altında (kullanılan + bekleyen < 32) ve kalan kadar; tek workspace'in hatası turu düşürmez.
export async function enqueueAuto(admin: SupabaseClient, now: Date = new Date(), only?: string[]): Promise<{ queued: number; workspaces: number; failed: number }> {
  const byWs = new Map<string, { source: AnalysisSource; id: string; shortcode: string; bicim: "reels" | "carousel" }[]>();
  const push = (source: AnalysisSource, rows: Cand[] | null) => {
    for (const r of rows ?? []) {
      const sc = shortcodeOf(r.permalink);
      if (!sc) continue;
      const list = byWs.get(r.workspace_id) ?? [];
      list.push({ source, id: r.id, shortcode: sc, bicim: r.media_type === "CAROUSEL_ALBUM" || r.media_type === "CAROUSEL" ? "carousel" : "reels" });
      byWs.set(r.workspace_id, list);
    }
  };
  // only: yalnız bu workspace'ler (test / elle süpürme).
  let cq = admin.from("competitor_posts").select("id, workspace_id, permalink, media_type").eq("is_outlier", true).in("media_type", COMPETITOR_MEDIA);
  let oq = admin.from("content_items").select("id, workspace_id, permalink, media_type").gte("outlier_ratio", AUTO_SWEEP_RATIO).in("media_type", OWN_MEDIA);
  if (only) {
    cq = cq.in("workspace_id", only);
    oq = oq.in("workspace_id", only);
  }
  const c = await cq.order("posted_at", { ascending: false }).limit(SWEEP_LIMIT);
  const o = await oq.order("posted_at", { ascending: false }).limit(SWEEP_LIMIT);
  if (c.error || o.error) throw new Error("Could not load outliers");
  push("competitor", c.data as Cand[]);
  push("own", o.data as Cand[]);

  let queued = 0;
  let failed = 0;
  for (const [ws, cands] of byWs) {
    try {
      const { data: jobs } = await admin.from("analysis_jobs").select("shortcode, status").eq("workspace_id", ws);
      const have = new Set((jobs ?? []).map((j: { shortcode: string }) => j.shortcode));
      const pending = (jobs ?? []).filter((j: { status: string }) => j.status === "queued" || j.status === "running").length;
      const room = Math.floor(MONTHLY_QUOTA * AUTO_QUEUE_RATIO) - (await quotaUsed(admin, ws, now)) - pending;
      const fresh = cands.filter((x) => !have.has(x.shortcode)).filter((x, i, a) => a.findIndex((y) => y.shortcode === x.shortcode) === i).slice(0, Math.max(0, room));
      if (fresh.length === 0) continue;
      const rows = fresh.map((x) => ({
        workspace_id: ws, source: x.source, shortcode: x.shortcode, format: x.bicim, trigger: "auto",
        ...(x.source === "competitor" ? { competitor_post_id: x.id } : { content_item_id: x.id }),
      }));
      const { error, data } = await admin.from("analysis_jobs").upsert(rows, { onConflict: "workspace_id,shortcode", ignoreDuplicates: true }).select("id");
      if (error) throw error;
      queued += data?.length ?? 0;
    } catch {
      failed++;
    }
  }
  return { queued, workspaces: byWs.size, failed };
}
