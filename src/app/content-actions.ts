"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { rateLimit } from "@/lib/billing/usage";
import { zernioAdminFor } from "@/lib/content/zernio-profile";
import { connectDemo, connectMode, disconnect, STATE_COOKIE, zernioAuthUrl } from "@/lib/content/connect";
import { runOwnContentFetch, type DueConnection } from "@/lib/content/service";
import { ContentFetchError, type ContentErrorCode } from "@/lib/content/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ContentActionError = ContentErrorCode | "auth" | "busy" | "daily";
export type ContentActionResult = { ok: true; authUrl?: string } | { ok: false; error: ContentActionError };

// Oturumlu kullanıcının workspace'i (RLS: yalnız üyesi olduğu). Yoksa null.
async function currentWorkspace(): Promise<{ id: string } | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data: ws } = await supabase.from("workspaces").select("id").limit(1).maybeSingle();
  return ws ?? null;
}

async function baseUrl(): Promise<string> {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "127.0.0.1:3052";
  return `${h.get("x-forwarded-proto") ?? "http"}://${host}`;
}

export async function connectInstagram(): Promise<ContentActionResult> {
  const ws = await currentWorkspace();
  if (!ws) return { ok: false, error: "auth" };
  const mode = connectMode();
  if (mode === "none") return { ok: false, error: "not_configured" };

  if (mode === "demo") {
    const res = await connectDemo(createAdminClient(), ws.id);
    revalidatePath("/");
    if (!res.ok) return { ok: false, error: res.code };
    return res.fetched && !res.fetched.ok ? { ok: false, error: res.fetched.code } : { ok: true };
  }

  const apiKey = process.env.ZERNIO_API_KEY;
  if (!apiKey) return { ok: false, error: "not_configured" };
  // Hız sınırı: her deneme Zernio'da profil/bağlantı adresi üretir; tekrar tekrar tetiklemeyi keser (dış çağrıdan önce).
  if (!(await rateLimit(createAdminClient(), ws.id, "content_connect"))) return { ok: false, error: "daily" };
  try {
    const profileId = await zernioAdminFor("zernio", apiKey).ensureProfile(ws.id); // çalışma alanı başına profil
    const { authUrl, state } = await zernioAuthUrl({ profileId, redirectUrl: `${await baseUrl()}/api/connect/zernio/callback`, apiKey });
    (await cookies()).set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/api/connect" });
    return { ok: true, authUrl };
  } catch (e) {
    return { ok: false, error: e instanceof ContentFetchError ? e.code : "failed" };
  }
}

export async function refreshContent(): Promise<ContentActionResult> {
  const supabase = await createClient();
  // RLS: başka workspace'in bağlantısı görünmez.
  const { data: row } = await supabase
    .from("connections")
    .select("id, workspace_id, attempts, external_account_id, external_profile_id, username, last_run_at")
    .maybeSingle();
  if (!row) return { ok: false, error: "auth" };
  const admin = createAdminClient();
  // Hız sınırı: ücretli yeniden çekimi (Zernio) tekrar tekrar tetiklemeyi keser.
  if (!(await rateLimit(admin, (row as { workspace_id: string }).workspace_id, "content_refresh"))) return { ok: false, error: "daily" };
  const outcome = await runOwnContentFetch(admin, row as DueConnection);
  revalidatePath("/");
  return outcome.ok ? { ok: true } : { ok: false, error: outcome.code };
}

export async function disconnectInstagram(): Promise<ContentActionResult> {
  const ws = await currentWorkspace();
  if (!ws) return { ok: false, error: "auth" };
  const ok = await disconnect(createAdminClient(), ws.id);
  revalidatePath("/");
  return ok ? { ok: true } : { ok: false, error: "failed" };
}

