import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTO_SWEEP_RATIO, MONTHLY_QUOTA } from "@/lib/analysis/config";
import type { AnalysisCard, AnalysisSource } from "@/lib/analysis/types";
import { monthKey } from "@/lib/billing/usage";
import type { AnalysisData, JobRow, JobStatus } from "./types";

// Sunucu tarafı (sayfa): kullanıcı oturumuyla (RLS) analiz işleri, kota, analiz edilebilir gönderiler ve tablo kümeleri.
// Kümeler (SPEC "Tablo kümeleri V1"): rakip = is_outlier gönderiler; kendi = content_items outlier_ratio ≥ 2.
const COMP_VIDEO = new Set(["VIDEO", "CAROUSEL_ALBUM"]);
const OWN_VIDEO = new Set(["REELS", "VIDEO", "CAROUSEL"]);

type RawJob = { id: string; source: AnalysisSource; competitor_post_id: string | null; content_item_id: string | null; shortcode: string; status: JobStatus; card: AnalysisCard | null };

export async function loadAnalysisData(supabase: SupabaseClient, opts: { health: boolean; connectionId: string | null }): Promise<AnalysisData> {
  const [jobsRes, usageRes, compRes, ownRes] = await Promise.all([
    supabase.from("analysis_jobs").select("id, source, competitor_post_id, content_item_id, shortcode, status, card").order("created_at", { ascending: false }).limit(300),
    supabase.from("usage_monthly").select("analyses").eq("month", monthKey(new Date())).maybeSingle(),
    supabase.from("competitor_posts").select("id, media_type").eq("is_outlier", true),
    opts.connectionId
      ? supabase.from("content_items").select("id, external_id, media_type, outlier_ratio").eq("connection_id", opts.connectionId).order("posted_at", { ascending: false }).limit(500)
      : Promise.resolve({ data: [] as { id: string; external_id: string; media_type: string | null; outlier_ratio: number | string | null }[] }),
  ]);
  const comp = (compRes.data ?? []) as { id: string; media_type: string | null }[];
  const own = (ownRes.data ?? []) as { id: string; external_id: string; media_type: string | null; outlier_ratio: number | string | null }[];
  const jobs: JobRow[] = ((jobsRes.data ?? []) as RawJob[]).map((j) => ({
    id: j.id, source: j.source, postId: (j.source === "competitor" ? j.competitor_post_id : j.content_item_id) ?? "", shortcode: j.shortcode, status: j.status, card: j.card,
  }));
  const compOut = new Set(comp.map((p) => p.id));
  const ownOut = new Set(own.filter((p) => p.outlier_ratio != null && Number(p.outlier_ratio) >= AUTO_SWEEP_RATIO).map((p) => p.id));
  const used = Number((usageRes.data as { analyses?: number } | null)?.analyses ?? 0);
  return {
    jobs,
    quotaFull: used >= MONTHLY_QUOTA,
    health: opts.health,
    analyzable: [...comp.filter((p) => COMP_VIDEO.has(p.media_type ?? "")).map((p) => p.id), ...own.filter((p) => OWN_VIDEO.has(p.media_type ?? "")).map((p) => p.id)],
    ownIds: Object.fromEntries(own.map((p) => [p.external_id, p.id])),
    sets: {
      competitor: jobs.filter((j) => j.source === "competitor" && compOut.has(j.postId)).map((j) => j.id),
      own: jobs.filter((j) => j.source === "own" && ownOut.has(j.postId)).map((j) => j.id),
    },
  };
}
