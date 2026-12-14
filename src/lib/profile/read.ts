import type { SupabaseClient } from "@supabase/supabase-js";
import { levelOf, monthKey, type UsageLevel } from "@/lib/billing/usage";
import { profileQuality, type QualityResult } from "@/lib/scoring";
import type { ProfileRow } from "./map";

// Çerez: "Şimdilik geç" (profil akışı atlandı). 30 gün.
export const SKIP_COOKIE = "yayin_skip_profile";
export const SKIP_MAX_AGE_S = 30 * 24 * 3600;

export type CandidateView = { username: string; score: number; grp: "similar" | "target"; reasons: { key: string; value: number; detail?: { n?: number; terms?: string[]; ratio?: number } }[] };
export type ProfileView = {
  profile: ProfileRow | null;
  quality: QualityResult | null;
  candidates: CandidateView[];
  competitorCount: number;
  usageLevel: UsageLevel;
};

// İstemci (RLS) rolüyle okunur: yalnız kullanıcının workspace'i. Kalite her okumada canlı hesaplanır (rakip sayısı güncel kalsın).
export async function loadProfileView(supabase: SupabaseClient, now: Date = new Date()): Promise<ProfileView> {
  const [{ data: profile }, { data: cands }, { data: comps }, { data: usage }] = await Promise.all([
    supabase.from("business_profiles").select("*").maybeSingle(),
    supabase.from("competitor_candidates").select("username, score, grp, reasons").eq("status", "suggested").order("score", { ascending: false }),
    supabase.from("competitors").select("id"),
    supabase.from("usage_monthly").select("apify_usd, llm_usd").eq("month", monthKey(now)).maybeSingle(),
  ]);
  const p = (profile as ProfileRow | null) ?? null;
  const competitorCount = comps?.length ?? 0;
  const quality = p ? profileQuality({ igUsername: p.ig_username, fieldState: p.field_state ?? {}, approvedCompetitors: competitorCount, now }) : null;
  return {
    profile: p,
    quality,
    candidates: ((cands ?? []) as { username: string; score: number | string; grp: "similar" | "target"; reasons: { key: string; value: number; detail?: { n?: number; terms?: string[]; ratio?: number } }[] }[]).map((c) => ({
      username: c.username, score: Number(c.score), grp: c.grp, reasons: Array.isArray(c.reasons) ? c.reasons : [],
    })),
    competitorCount,
    usageLevel: levelOf(Number((usage as { apify_usd: number | string } | null)?.apify_usd ?? 0) + Number((usage as { llm_usd: number | string } | null)?.llm_usd ?? 0)),
  };
}
