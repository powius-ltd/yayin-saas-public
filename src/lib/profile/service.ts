import type { SupabaseClient } from "@supabase/supabase-js";
import { getAiSource } from "@/lib/ai/source";
import { LLM_DRAFT_EST_USD, llmCostUsd, rateLimit, usage } from "@/lib/billing/usage";
import { getAccounts } from "@/lib/competitors/cache";
import { runDiscovery } from "@/lib/competitors/discovery";
import { CompetitorFetchError } from "@/lib/competitors/types";
import { parseUsername } from "@/lib/competitors/username";
import { profileQuality, type FieldState } from "@/lib/scoring";
import { CARD_FIELDS, draftToRow, followerBandOf, isFilled, validateField, type CardField, type ProfileRow } from "./map";

// Profil yazımı yalnız service rolüyle (istemci yalnız select, 0006). Her giriş noktası üyeliği kendisi doğrular:
// çağıran (server eylemi) oturumdan userId + ws verir; üye değilse "auth". Hata metni ürün dilinde, tek cümle, sağlayıcı metni yok.
export type ProfileError = "auth" | "invalid" | "no_profile" | "budget" | "daily";
export type ProfileOutcome = { ok: true; draft: "ready" | "fallback"; quality: number } | { ok: false; error: ProfileError; message?: string };
export type FieldOutcome = { ok: true; quality: number } | { ok: false; error: ProfileError; message?: string };

type Who = { userId: string; ws: string };

async function isMember(admin: SupabaseClient, who: Who): Promise<boolean> {
  const { data } = await admin.from("members").select("user_id").eq("workspace_id", who.ws).eq("user_id", who.userId).maybeSingle();
  return !!data;
}

async function competitorCount(admin: SupabaseClient, ws: string): Promise<number> {
  const { count } = await admin.from("competitors").select("id", { count: "exact", head: true }).eq("workspace_id", ws);
  return count ?? 0;
}

export async function qualityOf(admin: SupabaseClient, ws: string, row: Pick<ProfileRow, "ig_username" | "field_state">, now = new Date()) {
  return profileQuality({ igUsername: row.ig_username, fieldState: row.field_state, approvedCompetitors: await competitorCount(admin, ws), now });
}

// Rakip onayından sonra çağrılır: kalite çubuğu güncel kalsın.
export async function recomputeQuality(admin: SupabaseClient, ws: string): Promise<void> {
  const { data } = await admin.from("business_profiles").select("ig_username, field_state").eq("workspace_id", ws).maybeSingle();
  if (!data) return;
  const q = await qualityOf(admin, ws, data as ProfileRow);
  await admin.from("business_profiles").update({ quality: q.quality, updated_at: new Date().toISOString() }).eq("workspace_id", ws);
}

// @hesap -> önbellek -> YZ taslağı -> business_profiles (field_state ai). Gizli/boş hesap ya da YZ yok: boş kartlar (fallback).
export async function startProfile(admin: SupabaseClient, who: Who, input: string, opts: { now?: Date } = {}): Promise<ProfileOutcome> {
  if (!(await isMember(admin, who))) return { ok: false, error: "auth" };
  const parsed = parseUsername(input);
  if (!parsed.ok) return { ok: false, error: "invalid", message: "Enter a valid Instagram username." };
  const now = opts.now ?? new Date();
  const startedAt = new Date();
  const username = parsed.username;
  // Hız sınırı (günde 5 başlatma) ve bütçe kapısı: para harcayan çağrılardan ÖNCE.
  if (!(await rateLimit(admin, who.ws, "profile_start"))) return { ok: false, error: "daily", message: "Daily profile limit reached." };

  let draftStatus: "ready" | "fallback" = "fallback";
  let patch: Partial<ProfileRow> = { keywords: [] };
  let followers = 0;
  let fieldState: FieldState = draftToRow(null, now).fieldState;
  let runError: string | null = null;

  try {
    const acc = (await getAccounts(admin, [username], who.ws, { now, guard: true })).accounts[username];
    if (acc && !acc.isPrivate) {
      followers = acc.followers;
      const empty = acc.bio.trim() === "" && acc.posts.length === 0;
      if (!empty) {
        // YZ maliyeti ayrı sütunda (llm_usd), tavana toplamla girer: önce atomik ayırma, sonra gerçek tutarla düzeltme.
        // Global günlük sigorta da çağrıdan ÖNCE (workspace ayırması alınamazsa global geri verilir).
        const estimated = process.env.AI_SOURCE !== "claude";
        if (!(await usage.globalReserve(admin, LLM_DRAFT_EST_USD, now))) return { ok: false, error: "budget", message: "Monthly budget reached." };
        if (!(await usage.reserve(admin, who.ws, { llmUsd: LLM_DRAFT_EST_USD, estimated }, now))) {
          await usage.globalAdd(admin, -LLM_DRAFT_EST_USD, now).catch(() => null);
          return { ok: false, error: "budget", message: "Monthly budget reached." };
        }
        let ai: Awaited<ReturnType<ReturnType<typeof getAiSource>["draftProfile"]>>;
        try {
          ai = await getAiSource().draftProfile({
            bio: acc.bio, captions: acc.posts.slice(0, 5).map((p) => p.caption), externalUrl: acc.externalUrl, hashtags: acc.topHashtags,
          });
        } catch {
          // Beklenmedik hata: istek çıkmadıysa ayırma iade edilir (çıkıp çıkmadığı bilinmiyorsa kalır; kaynaklar hata fırlatmaz, sonuç koduyla döner).
          await usage.charge(admin, who.ws, { llmUsd: -LLM_DRAFT_EST_USD, estimated }, now).catch(() => null);
          await usage.globalAdd(admin, -LLM_DRAFT_EST_USD, now).catch(() => null);
          throw new Error("AI failed");
        }
        // Gerçek tutar: başarılıysa token/tahmin; not_configured'da istek çıkmadı (tam iade); diğer hatada istek çıkmış olabilir (ayırma kalır).
        const actual = ai.ok ? (ai.usage ? llmCostUsd(ai.usage) : LLM_DRAFT_EST_USD) : ai.code === "not_configured" ? 0 : LLM_DRAFT_EST_USD;
        const delta = actual - LLM_DRAFT_EST_USD;
        // Pozitif fark tavan kontrolüyle ayrılır; sığmasa da harcanmış tutar deftere yazılır (defter gerçeği söyler).
        if (delta > 0 && (await usage.reserve(admin, who.ws, { llmUsd: delta, estimated }, now))) { /* ayrıldı */ }
        else await usage.charge(admin, who.ws, { llmUsd: delta, estimated }, now).catch(() => null);
        if (delta !== 0) await usage.globalAdd(admin, delta, now).catch(() => null); // global defter de gerçek tutara (koşulsuz)
        if (ai.ok) {
          const d = draftToRow(ai.value, now);
          patch = d.patch;
          fieldState = d.fieldState;
          draftStatus = "ready";
        } else runError = ai.code;
      } else runError = "empty_account";
    } else runError = "not_public";
  } catch (e) {
    if (e instanceof CompetitorFetchError && e.code === "budget") return { ok: false, error: "budget", message: "Monthly budget reached." };
    runError = "failed"; // ham hata metni yazılmaz
  }

  const { data: prev } = await admin.from("business_profiles").select("version").eq("workspace_id", who.ws).maybeSingle();
  const row = {
    workspace_id: who.ws, ig_username: username, follower_band: followerBandOf(followers), product_type: null, product_text: null, health_segment: null,
    audience_text: null, language: null, price_band: null, channel_primary: null, channel_secondary: null, goal_sales_month: null, goal_follower_band: null,
    ...patch, field_state: fieldState, draft_status: draftStatus, version: ((prev as { version: number } | null)?.version ?? 0) + 1, updated_at: now.toISOString(),
  };
  const q = await qualityOf(admin, who.ws, { ig_username: username, field_state: fieldState }, now);
  const { error } = await admin.from("business_profiles").upsert({ ...row, quality: q.quality }, { onConflict: "workspace_id" });
  await admin.from("runs").insert({
    workspace_id: who.ws, kind: "profile_draft", started_at: startedAt.toISOString(), finished_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt.getTime(), status: error || runError === "failed" ? "error" : "ok", summary: draftStatus, error: error ? "failed" : runError,
  });
  if (error) return { ok: false, error: "invalid", message: "Could not save the profile." };

  // Profil yazılınca aday keşfi (bütçe/hata profili düşürmez).
  await runDiscovery(admin, who.ws, { now }).catch(() => null);
  return { ok: true, draft: draftStatus, quality: q.quality };
}

async function load(admin: SupabaseClient, ws: string): Promise<ProfileRow | null> {
  const { data } = await admin.from("business_profiles").select("*").eq("workspace_id", ws).maybeSingle();
  return (data as ProfileRow | null) ?? null;
}

async function save(admin: SupabaseClient, row: ProfileRow, patch: Partial<ProfileRow>, field: CardField, now: Date): Promise<FieldOutcome> {
  const next = { ...row, ...patch };
  const fieldState: FieldState = { ...row.field_state, [field]: { src: "user", at: now.toISOString() } };
  const q = await qualityOf(admin, row.workspace_id, { ig_username: next.ig_username, field_state: fieldState }, now);
  const { error } = await admin
    .from("business_profiles")
    .update({ ...patch, field_state: fieldState, quality: q.quality, version: row.version + 1, updated_at: now.toISOString() })
    .eq("workspace_id", row.workspace_id);
  return error ? { ok: false, error: "invalid", message: "Could not save the profile." } : { ok: true, quality: q.quality };
}

const asField = (f: string): CardField | null => ((CARD_FIELDS as readonly string[]).includes(f) ? (f as CardField) : null);

// ✓ Doğru: dolu alanı kullanıcı onayı yapar (src user).
export async function confirmField(admin: SupabaseClient, who: Who, fieldName: string, opts: { now?: Date } = {}): Promise<FieldOutcome> {
  if (!(await isMember(admin, who))) return { ok: false, error: "auth" };
  const field = asField(fieldName);
  if (!field) return { ok: false, error: "invalid", message: "Unknown field." };
  const row = await load(admin, who.ws);
  if (!row) return { ok: false, error: "no_profile", message: "Start your profile first." };
  if (!isFilled(field, row)) return { ok: false, error: "invalid", message: "This card is empty; fill it in first." };
  return save(admin, row, {}, field, opts.now ?? new Date());
}

// ✎ Değiştir: doğrular, yazar, kullanıcı alanı olarak işaretler, kaliteyi yeniden hesaplar.
export async function updateField(admin: SupabaseClient, who: Who, fieldName: string, value: unknown, opts: { now?: Date } = {}): Promise<FieldOutcome> {
  if (!(await isMember(admin, who))) return { ok: false, error: "auth" };
  const field = asField(fieldName);
  if (!field) return { ok: false, error: "invalid", message: "Unknown field." };
  const v = validateField(field, value);
  if (!v.ok) return { ok: false, error: "invalid", message: v.message };
  const row = await load(admin, who.ws);
  if (!row) return { ok: false, error: "no_profile", message: "Start your profile first." };
  return save(admin, row, v.patch, field, opts.now ?? new Date());
}
