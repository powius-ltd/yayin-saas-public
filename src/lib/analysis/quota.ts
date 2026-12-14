import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTO_QUEUE_RATIO, MONTHLY_QUOTA } from "./config";
import { monthKey } from "@/lib/billing/usage";

export type Trigger = "manual" | "auto";
export type QuotaCheck = { ok: true; used: number } | { ok: false; used: number; reason: "quota" | "auto_paused" };

export async function quotaUsed(admin: SupabaseClient, ws: string, now: Date = new Date()): Promise<number> {
  const { data } = await admin.from("usage_monthly").select("analyses").eq("workspace_id", ws).eq("month", monthKey(now)).maybeSingle();
  return Number((data as { analyses?: number } | null)?.analyses ?? 0);
}

// Salt okuma (hızlı ret / arayüz). Kapı `reserveQuota`dır. ≥%80: otomatik durur, manuel sürer; %100: ikisi de durur.
export async function canAnalyze(admin: SupabaseClient, ws: string, trigger: Trigger, now: Date = new Date()): Promise<QuotaCheck> {
  const used = await quotaUsed(admin, ws, now);
  if (used >= MONTHLY_QUOTA) return { ok: false, used, reason: "quota" };
  if (trigger === "auto" && used >= MONTHLY_QUOTA * AUTO_QUEUE_RATIO) return { ok: false, used, reason: "auto_paused" };
  return { ok: true, used };
}

// Atomik ayırma (0011): sınıra sığıyorsa +1 ve true.
export async function reserveQuota(admin: SupabaseClient, ws: string, now: Date = new Date()): Promise<boolean> {
  const { data, error } = await admin.rpc("analysis_quota_reserve", { p_ws: ws, p_month: monthKey(now), p_limit: MONTHLY_QUOTA });
  if (error) throw new Error("Could not reserve analysis quota");
  return data === true;
}

// Yalnız istek ÇIKMADAN oluşan hatada.
export async function releaseQuota(admin: SupabaseClient, ws: string, now: Date = new Date()): Promise<void> {
  const { error } = await admin.rpc("analysis_quota_release", { p_ws: ws, p_month: monthKey(now) });
  if (error) throw new Error("Could not release analysis quota");
}
