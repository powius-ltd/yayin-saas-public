import type { SupabaseClient } from "@supabase/supabase-js";

// Aylık kullanım defteri (usage_monthly). Tavan Apify + LLM TOPLAMI üzerinden; iki ayrı sütun (güvenlik incelemesi). Yazımlar atomik DB fonksiyonlarıyla (0009).
export const USAGE_CAP_USD = 1.5; // tahmin: workspace başına aylık toplam (Apify + LLM) tavanı
export const WARN_RATIO = 0.8; // ≥%80: "yeni öneri" kapalı
export const FULL_RATIO = 1; // ≥%100: keşif durur, izleme sürer
export const COST_PROFILE_USD = 0.0026; // ölçülen: profil başına (güvenlik incelemesi, 7 Ara)
export const COST_REEL_USD = 0.003; // ölçülen 7 Ara: reel aktörü sonuç başına ~0,0026–0,003 $ (üst değer)
export const COST_SEARCH_USD = 0.0026; // tahmin: arama/hashtag sonucu başına
export const DISCOVERY_PROFILE_CAP = 30; // tahmin: keşif başına en çok profil

export const LLM_DRAFT_EST_USD = 0.01; // tahmin: profil taslağı başına ayırma/tahmini YZ maliyeti
export const LLM_PRICE_PER_MTOK = { input: 3, output: 15 } as const; // tahmin ($/milyon token; model fiyatı gelince düzelt)
export const RATE_LIMITS = {
  profile_start: { limit: 5, hours: 24 }, // tahmin: günde 5 profil başlatma
  competitor_add: { limit: 20, hours: 24 }, // tahmin: günde 20 rakip ekleme
  refetch_ws: { limit: 20, hours: 24 }, // tahmin: workspace başına günde 20 "şimdi çek"
  refetch_one: { limit: 2, hours: 1 }, // tahmin: rakip başına saatte 2 "şimdi çek"
  discovery_refresh: { limit: 5, hours: 24 }, // tahmin: günde 5 "daha fazla öneri" (ücretli keşif)
  content_refresh: { limit: 10, hours: 24 }, // tahmin: günde 10 kendi içerik "şimdi yenile"
  content_connect: { limit: 5, hours: 24 }, // tahmin: günde 5 Instagram bağlama denemesi (Zernio profil + bağlantı adresi)
} as const;
export const HARD_CAP_FACTOR = 3; // tahmin: aylık toplam harcama ≥ 3×tavan ise izleme de durur
export const GLOBAL_DAILY_USD_FUSE = 25; // tahmin: tüm workspace'lerin günlük toplam gerçek çağrı harcaması üst sınırı

export type UsageLevel = "ok" | "warn" | "full";
export type UsageState = { apifyUsd: number; llmUsd: number; totalUsd: number; estimated: boolean; ratio: number; level: UsageLevel };

export function monthKey(now: Date | string | number): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export function levelOf(apifyUsd: number): UsageLevel {
  const r = apifyUsd / USAGE_CAP_USD;
  return r >= FULL_RATIO ? "full" : r >= WARN_RATIO ? "warn" : "ok";
}

type Row = { apify_usd: number | string; llm_usd: number | string; estimated: boolean };

async function readRow(admin: SupabaseClient, ws: string, month: string): Promise<Row | null> {
  const { data } = await admin.from("usage_monthly").select("apify_usd, llm_usd, estimated").eq("workspace_id", ws).eq("month", month).maybeSingle();
  return (data as Row | null) ?? null;
}

export async function state(admin: SupabaseClient, ws: string, now: Date | string | number = new Date()): Promise<UsageState> {
  const row = await readRow(admin, ws, monthKey(now));
  const apifyUsd = Number(row?.apify_usd ?? 0);
  const llmUsd = Number(row?.llm_usd ?? 0);
  const totalUsd = apifyUsd + llmUsd;
  return { apifyUsd, llmUsd, totalUsd, estimated: row?.estimated ?? false, ratio: totalUsd / USAGE_CAP_USD, level: levelOf(totalUsd) };
}

// Salt okuma (bilgi/arayüz için). Harcamadan önceki KAPI `reserve`'dir; canSpend tek başına yarışa açıktır.
export async function canSpend(admin: SupabaseClient, ws: string, usd: number, now: Date | string | number = new Date()): Promise<boolean> {
  return (await state(admin, ws, now)).totalUsd + usd <= USAGE_CAP_USD + 1e-9;
}

type Amount = { apifyUsd?: number; llmUsd?: number; estimated: boolean };

// Atomik ayırma (bütçe kapısı): tavana sığıyorsa deftere yazar ve true; sığmıyorsa hiçbir şey yazmaz, false (çağrı yapılmaz).
// cap: varsayılan aylık tavan; izleme yolu ikinci sert tavanı (HARD_CAP_FACTOR × tavan) aynı atomik kapıyla verir.
export async function reserve(admin: SupabaseClient, ws: string, amount: Amount, now: Date | string | number = new Date(), cap: number = USAGE_CAP_USD): Promise<boolean> {
  const { data, error } = await admin.rpc("usage_reserve", {
    p_ws: ws, p_month: monthKey(now), p_apify: amount.apifyUsd ?? 0, p_llm: amount.llmUsd ?? 0, p_cap: cap, p_estimated: amount.estimated,
  });
  if (error) throw new Error("Could not reserve budget");
  return data === true;
}

// Koşulsuz artımlı yazım (atomik). Negatif tutar = ayırmayı bırakma / gerçek tutarla düzeltme.
export async function charge(admin: SupabaseClient, ws: string, amount: Amount, now: Date | string | number = new Date()): Promise<void> {
  const { error } = await admin.rpc("usage_add", {
    p_ws: ws, p_month: monthKey(now), p_apify: amount.apifyUsd ?? 0, p_llm: amount.llmUsd ?? 0, p_estimated: amount.estimated,
  });
  if (error) throw new Error("Could not record usage");
}

// Workspace başına hız sınırı (atomik). false = sınır doldu. key: aynı türde ayrı sayaç (ör. rakip başına).
export async function rateLimit(admin: SupabaseClient, ws: string, kind: keyof typeof RATE_LIMITS, key?: string): Promise<boolean> {
  const r = RATE_LIMITS[kind];
  const { data, error } = await admin.rpc("rate_check", { p_ws: ws, p_kind: key ? `${kind}:${key}` : kind, p_limit: r.limit, p_window: `${r.hours} hours` });
  if (error) throw new Error("Could not check rate limit");
  return data === true;
}

// Global günlük sigorta: tüm workspace'ler toplamı günde `cap`'i aşacaksa false (atomik). Gerçek çağrılardan önce.
export async function globalReserve(admin: SupabaseClient, usd: number, now: Date | string | number = new Date(), cap: number = GLOBAL_DAILY_USD_FUSE): Promise<boolean> {
  const { data, error } = await admin.rpc("global_spend_reserve", { p_day: new Date(now).toISOString().slice(0, 10), p_usd: usd, p_cap: cap });
  if (error) throw new Error("Could not check global budget");
  return data === true;
}

// Global sigortaya koşulsuz artımlı yazım (0015): harcanmış tutarın düzeltmesi ve iadesi. Kapı DEĞİL (kapı globalReserve).
export async function globalAdd(admin: SupabaseClient, usd: number, now: Date | string | number = new Date()): Promise<void> {
  const { error } = await admin.rpc("global_spend_add", { p_day: new Date(now).toISOString().slice(0, 10), p_usd: usd });
  if (error) throw new Error("Could not record global spend");
}

// Gerçek token kullanımından YZ maliyeti ($).
export function llmCostUsd(u: { inputTokens: number; outputTokens: number }): number {
  return (u.inputTokens * LLM_PRICE_PER_MTOK.input + u.outputTokens * LLM_PRICE_PER_MTOK.output) / 1_000_000;
}

export const usage = { state, canSpend, reserve, charge, rateLimit, globalReserve, globalAdd };
