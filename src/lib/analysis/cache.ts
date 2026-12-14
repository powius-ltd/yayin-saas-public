import type { SupabaseClient } from "@supabase/supabase-js";
import { CACHE_DAYS, PARTIAL_CACHE_DAYS } from "./config";
import type { AnalysisCard, Dokum } from "./types";

// Ortak önbellek post_analysis: workspace'siz, yalnız service rolü. Anahtar shortcode + prompt_v + model_v.
const DAY = 86_400_000;
export type CacheKey = { shortcode: string; promptV: number; modelV: string };
export type CacheRow = { card: AnalysisCard; durum: "tam" | "kismi"; created_at: string };

export async function getCached(admin: SupabaseClient, k: CacheKey, now: Date = new Date()): Promise<CacheRow | null> {
  const { data } = await admin.from("post_analysis").select("card, durum, created_at").eq("shortcode", k.shortcode).eq("prompt_v", k.promptV).eq("model_v", k.modelV).maybeSingle();
  const row = data as CacheRow | null;
  if (!row) return null;
  const ttl = (row.durum === "kismi" ? PARTIAL_CACHE_DAYS : CACHE_DAYS) * DAY; // kısmi = negatif önbellek, kısa
  return now.getTime() - new Date(row.created_at).getTime() < ttl ? row : null;
}

// dokum (v2): zaman damgalı döküm ayrı sütunda (0013); job.card izdüşümüne girmez, istemci okuyamaz.
export async function putCached(admin: SupabaseClient, k: CacheKey, card: AnalysisCard, costUsd: number, now: Date = new Date(), dokum: Dokum | null = null): Promise<void> {
  const { error } = await admin.from("post_analysis").upsert(
    { shortcode: k.shortcode, prompt_v: k.promptV, model_v: k.modelV, format: card.bicim, durum: card.durum, card, dokum, dokum_at: dokum ? now.toISOString() : null, cost_usd: costUsd, created_at: now.toISOString() },
    { onConflict: "shortcode,prompt_v,model_v" },
  );
  if (error) throw new Error("Could not write analysis cache");
}

export async function purgeOld(admin: SupabaseClient, now: Date = new Date()): Promise<void> {
  await admin.from("post_analysis").delete().lt("created_at", new Date(now.getTime() - CACHE_DAYS * DAY).toISOString());
}
