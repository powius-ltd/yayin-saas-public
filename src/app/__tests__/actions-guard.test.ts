import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@/lib/billing/usage";

// Server eylemlerinin kapıları (bütçe güvenlik incelemesi, 7 Ara): Y1 ekleme service rolüyle, D4/Y2 yenilemelerde hız sınırı.
// Yerel Supabase gerekir; oturum istemcisi gerçek giriş yapmış kullanıcıdır (RLS geçerli), admin service rolüdür.
function localEnv(): Record<string, string> | null {
  try {
    const out = execSync("supabase status -o env", { stdio: ["ignore", "pipe", "ignore"], timeout: 20000 }).toString();
    const env: Record<string, string> = {};
    for (const line of out.split("\n")) {
      const m = line.match(/^(\w+)="?(.*?)"?$/);
      if (m) env[m[1]] = m[2];
    }
    return env.API_URL && env.SERVICE_ROLE_KEY && env.ANON_KEY ? env : null;
  } catch {
    return null;
  }
}
const env = localEnv();
const clients: { user: SupabaseClient | null; admin: SupabaseClient | null } = { user: null, admin: null };

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clients.user }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => clients.admin }));

(env ? describe : describe.skip)("server eylem kapıları (yerel DB)", () => {
  const stamp = Date.now();
  let admin: SupabaseClient;
  let userId = "";
  let ws = "";

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    clients.admin = admin;
    const email = `act-guard-${stamp}@example.test`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: "pass-12345!", email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    const c = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    const { error: e2 } = await c.auth.signInWithPassword({ email, password: "pass-12345!" });
    if (e2) throw e2;
    clients.user = c;
    ws = ((await admin.from("members").select("workspace_id").eq("user_id", userId).single()).data as { workspace_id: string }).workspace_id;
  });
  afterAll(async () => {
    if (ws) await admin.from("workspaces").delete().eq("id", ws);
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it("Y1: istemci doğrudan rakip ekleyemez; addCompetitor eylemi service rolüyle ekler ve hız sınırını yazar", async () => {
    const direct = await clients.user!.from("competitors").insert({ workspace_id: ws, username: "atolyenova", frequency: "weekly" });
    expect(direct.error?.code).toBe("42501");
    const { addCompetitor } = await import("../competitor-actions");
    const r = await addCompetitor("atolyenova", "weekly");
    expect(r).toEqual({ ok: true });
    const { data: rows } = await admin.from("competitors").select("username, frequency, status").eq("workspace_id", ws);
    expect(rows).toEqual([{ username: "atolyenova", frequency: "weekly", status: "ok" }]);
    const { count } = await admin.from("rate_events").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("kind", "competitor_add");
    expect(count).toBe(1);
  });

  it("Y2: refreshCandidates günlük sınır dolunca keşfi çalıştırmaz (daily)", async () => {
    const fill = Array.from({ length: RATE_LIMITS.discovery_refresh.limit }, () => ({ workspace_id: ws, kind: "discovery_refresh" }));
    expect((await admin.from("rate_events").insert(fill)).error).toBeNull();
    const { refreshCandidates } = await import("../candidate-actions");
    expect(await refreshCandidates()).toEqual({ ok: false, error: "daily" });
    const { count } = await admin.from("runs").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("kind", "competitor_discovery");
    expect(count).toBe(0);
  });

  it("D4: refreshContent günlük sınır dolunca çekim yapmaz (daily)", async () => {
    const conn = await admin.from("connections").insert({ workspace_id: ws, provider: "zernio", username: "demo.koc" }).select("id").single();
    expect(conn.error).toBeNull();
    const fill = Array.from({ length: RATE_LIMITS.content_refresh.limit }, () => ({ workspace_id: ws, kind: "content_refresh" }));
    expect((await admin.from("rate_events").insert(fill)).error).toBeNull();
    const { refreshContent } = await import("../content-actions");
    expect(await refreshContent()).toEqual({ ok: false, error: "daily" });
    const { count } = await admin.from("runs").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("kind", "own_content_fetch");
    expect(count).toBe(0);
  });

  it("B2: connectInstagram (Zernio) günlük sınır dolunca dış çağrı yapmaz (daily); sınır altında olay yazılır", async () => {
    vi.stubEnv("CONTENT_SOURCE", "zernio");
    vi.stubEnv("ZERNIO_API_KEY", "test-key");
    const real = globalThis.fetch;
    const f = vi.fn(async () => new Response("{}", { status: 500 })); // dış (Zernio) istek: düşer (failed)
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => (String(input instanceof Request ? input.url : input).startsWith(env!.API_URL) ? real(input, init) : f()));
    try {
      const { connectInstagram } = await import("../content-actions");
      expect((await connectInstagram()).ok).toBe(false);
      expect(f).toHaveBeenCalled(); // sınır altında Zernio'ya gidilir
      const { count } = await admin.from("rate_events").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("kind", "content_connect");
      expect(count).toBe(1);
      const fill = Array.from({ length: RATE_LIMITS.content_connect.limit - 1 }, () => ({ workspace_id: ws, kind: "content_connect" }));
      expect((await admin.from("rate_events").insert(fill)).error).toBeNull();
      f.mockClear();
      expect(await connectInstagram()).toEqual({ ok: false, error: "daily" });
      expect(f).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
