import type { SupabaseClient } from "@supabase/supabase-js";
import { ZERNIO_BASE } from "./zernio";
import { runOwnContentFetch, type DueConnection, type OwnFetchOutcome } from "./service";
import { ContentFetchError } from "./types";
import { zernioAdminFor, type ZernioAdmin } from "./zernio-profile";

// Bağlantı akışının iş mantığı (server eylemi ve callback ortak kullanır; I/O yalnız parametre olarak gelen istemciler/fetch).
// Mod: CONTENT_SOURCE zernio-fixture (varsayılan) => demo hesap; zernio => OAuth; meta => not_configured.
export type ConnectMode = "demo" | "zernio" | "none";
export function connectMode(source = process.env.CONTENT_SOURCE): ConnectMode {
  if (source === "zernio") return "zernio";
  if (source === "meta") return "none";
  return "demo";
}

// Zernio dönüşünde state doğrulaması için çerez (CSRF).
export const STATE_COOKIE = "zernio_connect_state";

export const DEMO_ACCOUNT = { externalAccountId: "acc_demo", username: "atolyenova_demo" };
const SELECT = "id, workspace_id, attempts, external_account_id, external_profile_id, username, last_run_at";

type Identity = { provider: "zernio"; external_account_id: string; external_profile_id: string | null; username: string };

// workspace başına tek Instagram bağlantısı (unique): varsa üzerine yazar, yeniden aktif eder.
async function upsertConnection(admin: SupabaseClient, workspaceId: string, id: Identity): Promise<DueConnection> {
  const { data, error } = await admin
    .from("connections")
    .upsert(
      {
        workspace_id: workspaceId,
        ...id,
        status: "active",
        attempts: 0,
        locked_at: null,
        last_error: null,
        last_run_at: null,
        next_run_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,platform" },
    )
    .select(SELECT)
    .single();
  if (error || !data) throw new ContentFetchError("failed", "Could not save connection");
  return data as DueConnection;
}

export type ConnectResult = { ok: true; fetched?: OwnFetchOutcome } | { ok: false; code: "failed" | "not_configured" };

// Sahte mod: demo hesabı bağlar ve ilk çekimi koşar.
export async function connectDemo(admin: SupabaseClient, workspaceId: string): Promise<ConnectResult> {
  try {
    const conn = await upsertConnection(admin, workspaceId, {
      provider: "zernio",
      external_account_id: DEMO_ACCOUNT.externalAccountId,
      external_profile_id: null,
      username: DEMO_ACCOUNT.username,
    });
    return { ok: true, fetched: await runOwnContentFetch(admin, conn) };
  } catch {
    return { ok: false, code: "failed" };
  }
}

// Gerçek mod 1. adım: Zernio'dan yetkilendirme adresi (GET /v1/connect/instagram). Yalnız https adresi kabul edilir.
export async function zernioAuthUrl(
  opts: { profileId: string; redirectUrl: string; apiKey: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ authUrl: string; state: string }> {
  const q = new URLSearchParams({ profileId: opts.profileId, redirect_url: opts.redirectUrl, loginMethod: "instagram_login" });
  let res: Response;
  try {
    res = await fetchImpl(`${ZERNIO_BASE}/connect/instagram?${q}`, {
      headers: { Authorization: `Bearer ${opts.apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ContentFetchError("failed", "Zernio request failed");
  }
  if (res.status === 401) throw new ContentFetchError("unauthorized", "Connection needs to be renewed");
  if (res.status === 402) throw new ContentFetchError("addon_required", "Plan limit reached");
  const body = (await res.json().catch(() => ({}))) as { authUrl?: unknown; state?: unknown };
  if (!res.ok || typeof body.authUrl !== "string" || typeof body.state !== "string") {
    throw new ContentFetchError("failed", "Zernio request failed");
  }
  if (new URL(body.authUrl).protocol !== "https:") throw new ContentFetchError("failed", "Zernio request failed");
  return { authUrl: body.authUrl, state: body.state };
}

export type CallbackParams = { connected: string | null; profileId: string | null; accountId: string | null; username: string | null; error: string | null };
export function readCallback(sp: URLSearchParams): CallbackParams {
  const g = (k: string) => sp.get(k);
  return { connected: g("connected"), profileId: g("profileId"), accountId: g("accountId"), username: g("username"), error: g("error") };
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const USERNAME_RE = /^[a-z0-9._]{1,30}$/;

// Gerçek mod 2. adım: callback parametrelerini doğrular, bağlantıyı yazar, ilk çekimi koşar.
export async function finishZernioConnect(admin: SupabaseClient, workspaceId: string, p: CallbackParams): Promise<ConnectResult> {
  if (p.error || p.connected !== "true" || !p.accountId || !ID_RE.test(p.accountId)) return { ok: false, code: "failed" };
  if (p.profileId && !ID_RE.test(p.profileId)) return { ok: false, code: "failed" };
  const username = (p.username ?? "").toLowerCase();
  if (!USERNAME_RE.test(username)) return { ok: false, code: "failed" };
  try {
    const conn = await upsertConnection(admin, workspaceId, {
      provider: "zernio",
      external_account_id: p.accountId,
      external_profile_id: p.profileId,
      username,
    });
    return { ok: true, fetched: await runOwnContentFetch(admin, conn) };
  } catch {
    return { ok: false, code: "failed" };
  }
}

// Bağlantıyı kaldırır: önce Zernio'daki hesap bağlantısı kesilir (hata olursa yerel kayıt kalır, yeniden denenebilir),
// sonra içerik ve günlükler zincirleme silinir (istemcinin silme yetkisi yok: service rolü). Sahte kaynakta uzak adım kaydedilir, ağ yok.
export async function disconnect(admin: SupabaseClient, workspaceId: string, zernio?: ZernioAdmin): Promise<boolean> {
  try {
    const { data } = await admin.from("connections").select("external_account_id").eq("workspace_id", workspaceId).maybeSingle();
    const accountId = (data as { external_account_id: string | null } | null)?.external_account_id;
    if (accountId) await (zernio ?? zernioAdminFor()).disconnectAccount(accountId);
  } catch {
    return false;
  }
  const { error } = await admin.from("connections").delete().eq("workspace_id", workspaceId);
  return !error;
}
