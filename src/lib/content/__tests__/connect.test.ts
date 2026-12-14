import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connectDemo, connectMode, disconnect, finishZernioConnect, readCallback, zernioAuthUrl } from "../connect";

describe("connectMode", () => {
  it("kaynağa göre mod", () => {
    expect(connectMode(undefined)).toBe("demo");
    expect(connectMode("zernio-fixture")).toBe("demo");
    expect(connectMode("zernio")).toBe("zernio");
    expect(connectMode("meta")).toBe("none");
  });
});

describe("zernioAuthUrl (sahte fetch)", () => {
  const ok = () => vi.fn().mockResolvedValue(new Response(JSON.stringify({ authUrl: "https://www.instagram.com/oauth/x", state: "st1" }), { status: 200 }));
  it("adres, sorgu ve Bearer başlığı", async () => {
    const f = ok();
    const r = await zernioAuthUrl({ profileId: "prof1", redirectUrl: "https://app.test/api/connect/zernio/callback", apiKey: "sk_test" }, f);
    expect(r).toEqual({ authUrl: "https://www.instagram.com/oauth/x", state: "st1" });
    const [url, init] = f.mock.calls[0];
    const u = new URL(url as string);
    expect(u.origin + u.pathname).toBe("https://zernio.com/api/v1/connect/instagram");
    expect(u.searchParams.get("profileId")).toBe("prof1");
    expect(u.searchParams.get("redirect_url")).toBe("https://app.test/api/connect/zernio/callback");
    expect(u.searchParams.get("loginMethod")).toBe("instagram_login");
    expect((init as RequestInit).headers).toEqual({ Authorization: "Bearer sk_test" });
  });
  it("https olmayan authUrl, 401 ve 402 reddedilir", async () => {
    const bad = vi.fn().mockResolvedValue(new Response(JSON.stringify({ authUrl: "javascript:alert(1)", state: "s" }), { status: 200 }));
    await expect(zernioAuthUrl({ profileId: "p", redirectUrl: "r", apiKey: "k" }, bad)).rejects.toMatchObject({ code: "failed" });
    const http = vi.fn().mockResolvedValue(new Response(JSON.stringify({ authUrl: "http://x.test", state: "s" }), { status: 200 }));
    await expect(zernioAuthUrl({ profileId: "p", redirectUrl: "r", apiKey: "k" }, http)).rejects.toMatchObject({ code: "failed" });
    const f401 = vi.fn().mockResolvedValue(new Response("{}", { status: 401 }));
    await expect(zernioAuthUrl({ profileId: "p", redirectUrl: "r", apiKey: "k" }, f401)).rejects.toMatchObject({ code: "unauthorized" });
    const f402 = vi.fn().mockResolvedValue(new Response("{}", { status: 402 }));
    await expect(zernioAuthUrl({ profileId: "p", redirectUrl: "r", apiKey: "k" }, f402)).rejects.toMatchObject({ code: "addon_required" });
  });
});

describe("readCallback", () => {
  it("parametreleri okur", () => {
    const p = readCallback(new URLSearchParams("connected=true&profileId=p1&accountId=a1&username=Abc"));
    expect(p).toMatchObject({ connected: "true", profileId: "p1", accountId: "a1", username: "Abc", error: null });
  });
});

function localEnv(): Record<string, string> | null {
  try {
    const out = execSync("supabase status -o env", { stdio: ["ignore", "pipe", "ignore"], timeout: 20000 }).toString();
    const env: Record<string, string> = {};
    for (const line of out.split("\n")) {
      const m = line.match(/^(\w+)="?(.*?)"?$/);
      if (m) env[m[1]] = m[2];
    }
    return env.API_URL && env.SERVICE_ROLE_KEY ? env : null;
  } catch {
    return null;
  }
}
const env = localEnv();
const run = env ? describe : describe.skip;

run("bağlan akışı (yerel DB)", () => {
  let admin: SupabaseClient;
  let userId = "";
  let ws = "";
  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `conn-${Date.now()}@example.test`, password: "pass-12345!", email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    ws = (await admin.from("members").select("workspace_id").eq("user_id", userId).single()).data!.workspace_id;
  });
  afterAll(async () => {
    await admin.from("workspaces").delete().eq("id", ws);
    await admin.auth.admin.deleteUser(userId);
  });

  it("sahte mod: demo hesap bağlanır, ilk çekim koşar; ikinci bağlan çoğaltmaz; kaldırınca içerik gider", async () => {
    const r = await connectDemo(admin, ws);
    expect(r).toMatchObject({ ok: true, fetched: { ok: true, posts: 19, days: 30 } });
    const { data: c } = await admin.from("connections").select("*").eq("workspace_id", ws);
    expect(c).toHaveLength(1);
    expect(c![0]).toMatchObject({ provider: "zernio", status: "active", username: "atolyenova_demo" });
    expect(await connectDemo(admin, ws)).toMatchObject({ ok: true });
    expect((await admin.from("connections").select("id").eq("workspace_id", ws)).data).toHaveLength(1);
    expect(await disconnect(admin, ws)).toBe(true);
    expect((await admin.from("connections").select("id").eq("workspace_id", ws)).data).toHaveLength(0);
    expect((await admin.from("content_items").select("id").eq("workspace_id", ws)).data).toHaveLength(0);
  });

  it("zernio callback: geçerli parametre bağlar, geçersiz kimlik/kullanıcı adı yazmaz", async () => {
    process.env.CONTENT_SOURCE = "zernio-fixture"; // ilk çekim fixture'dan
    const bad = (q: string) => finishZernioConnect(admin, ws, readCallback(new URLSearchParams(q)));
    expect(await bad("connected=false&accountId=a1&username=u")).toEqual({ ok: false, code: "failed" });
    expect(await bad("error=denied&platform=instagram")).toEqual({ ok: false, code: "failed" });
    expect(await bad("connected=true&accountId=a%201&username=u")).toEqual({ ok: false, code: "failed" });
    expect(await bad("connected=true&accountId=a1&username=Bad%20Name")).toEqual({ ok: false, code: "failed" });
    expect((await admin.from("connections").select("id").eq("workspace_id", ws)).data).toHaveLength(0);
    const ok = await bad("connected=true&profileId=p1&accountId=acc_9&username=Demo.Hesap");
    expect(ok).toMatchObject({ ok: true });
    const { data } = await admin.from("connections").select("external_account_id, external_profile_id").eq("workspace_id", ws).single();
    expect(data).toEqual({ external_account_id: "acc_9", external_profile_id: "p1" });
    await disconnect(admin, ws);
    delete process.env.CONTENT_SOURCE;
  });
});
