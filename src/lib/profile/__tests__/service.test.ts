import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { COST_PROFILE_USD, LLM_DRAFT_EST_USD, usage } from "@/lib/billing/usage";
import { confirmField, startProfile, updateField } from "../service";
import { validateField } from "../map";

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

describe("alan doğrulama (saf)", () => {
  it("tek cümle İngilizce hata, geçerli değer yama verir", () => {
    expect(validateField("price", { band: 7 })).toEqual({ ok: false, message: "Price band must be between 0 and 4." });
    expect(validateField("price", { band: 2 })).toEqual({ ok: true, patch: { price_band: 2 } });
    expect(validateField("audience", { text: "x".repeat(201) }).ok).toBe(false);
    expect(validateField("product", { type: "hack" }).ok).toBe(false);
    expect(validateField("channel", { primary: "dm", secondary: "dm" }).ok).toBe(false);
    expect(validateField("goal", {}).ok).toBe(false);
    expect(validateField("goal", { salesMonth: 5 })).toMatchObject({ ok: true });
    expect(validateField("price", "x").ok).toBe(false);
  });
});

(env ? describe : describe.skip)("profil servisi (yerel DB, fixture YZ)", () => {
  const stamp = Date.now();
  let admin: SupabaseClient;
  const users: string[] = [];
  let wsA = "", wsB = "", uA = "", uB = "";

  async function mk(tag: string) {
    const { data, error } = await admin.auth.admin.createUser({ email: `prof-${tag}-${stamp}@example.test`, password: "pass-12345!", email_confirm: true });
    if (error) throw error;
    users.push(data.user.id);
    const { data: ws } = await admin.from("members").select("workspace_id").eq("user_id", data.user.id).single();
    return { userId: data.user.id, ws: ws!.workspace_id as string };
  }
  const row = async (ws: string) => (await admin.from("business_profiles").select("*").eq("workspace_id", ws).single()).data!;

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    ({ userId: uA, ws: wsA } = await mk("a"));
    ({ userId: uB, ws: wsB } = await mk("b"));
  });
  afterAll(async () => {
    for (const ws of [wsA, wsB]) if (ws) await admin.from("workspaces").delete().eq("id", ws);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it("demo.koc: ready, alanlar YZ taslağı, kalite 35-50, keşif başladı", async () => {
    const r = await startProfile(admin, { userId: uA, ws: wsA }, "@Demo.Koc");
    expect(r).toMatchObject({ ok: true, draft: "ready" });
    const p = await row(wsA);
    expect(p).toMatchObject({ ig_username: "demo.koc", draft_status: "ready", channel_primary: "whatsapp", product_type: "group_program", language: "tr", version: 1 });
    expect(p.field_state.product.src).toBe("ai");
    expect(p.field_state.price.src).toBe("empty");
    expect(p.quality).toBeGreaterThanOrEqual(35);
    expect(p.quality).toBeLessThanOrEqual(50);
    const { data: cands } = await admin.from("competitor_candidates").select("id").eq("workspace_id", wsA);
    expect(cands!.length).toBe(8);
    const { data: runs } = await admin.from("runs").select("kind").eq("workspace_id", wsA);
    expect(runs!.map((x) => x.kind)).toEqual(expect.arrayContaining(["profile_draft", "competitor_discovery"]));
  });

  it("onay + düzeltme: tüm alanlar kullanıcı onaylı -> kalite 83 (rakipsiz)", async () => {
    const who = { userId: uA, ws: wsA };
    expect(await confirmField(admin, who, "goal")).toMatchObject({ ok: false, error: "invalid" }); // boş kart onaylanamaz
    expect(await updateField(admin, who, "price", { band: 9 })).toEqual({ ok: false, error: "invalid", message: "Price band must be between 0 and 4." });
    expect(await updateField(admin, who, "price", { band: 2 })).toMatchObject({ ok: true });
    expect(await updateField(admin, who, "goal", { salesMonth: 10, followerBand: 3 })).toMatchObject({ ok: true });
    for (const f of ["product", "audience", "channel"]) expect(await confirmField(admin, who, f)).toMatchObject({ ok: true });
    const p = await row(wsA);
    expect(Object.values(p.field_state as Record<string, { src: string }>).every((s) => s.src === "user")).toBe(true);
    expect(p.quality).toBe(83); // Σw=90 (ton V1.5): hesap 15 + 5 alan 60 = 75/90
    expect(p.version).toBeGreaterThan(1);
    expect(p).toMatchObject({ price_band: 2, goal_sales_month: 10, goal_follower_band: 3 });
  });

  it("gizli.hesap: fallback, boş kartlar, runs'ta yalnız kod", async () => {
    const r = await startProfile(admin, { userId: uB, ws: wsB }, "gizli.hesap");
    expect(r).toMatchObject({ ok: true, draft: "fallback" });
    const p = await row(wsB);
    expect(p).toMatchObject({ ig_username: "gizli.hesap", draft_status: "fallback", product_type: null, channel_primary: null });
    expect(Object.values(p.field_state as Record<string, { src: string }>).every((s) => s.src === "empty")).toBe(true);
    expect(p.quality).toBe(17);
    const { data: run } = await admin.from("runs").select("error, status").eq("workspace_id", wsB).eq("kind", "profile_draft").single();
    expect(run).toEqual({ error: "not_public", status: "ok" });
  });

  it("başka workspace'e yazma: auth", async () => {
    expect(await updateField(admin, { userId: uA, ws: wsB }, "price", { band: 1 })).toEqual({ ok: false, error: "auth" });
    expect(await confirmField(admin, { userId: uA, ws: wsB }, "product")).toEqual({ ok: false, error: "auth" });
    expect(await startProfile(admin, { userId: uA, ws: wsB }, "demo.koc")).toEqual({ ok: false, error: "auth" });
    expect((await row(wsB)).ig_username).toBe("gizli.hesap");
  });

  it("YZ maliyeti llm_usd'ye (tahmini) yazılır; tavan dolunca YZ ve Apify çağrısı olmadan budget", async () => {
    const { userId, ws } = await mk("d");
    const who = { userId, ws };
    expect(await startProfile(admin, who, "demo.koc")).toMatchObject({ ok: true, draft: "ready" });
    const u = await admin.from("usage_monthly").select("llm_usd, apify_usd, estimated").eq("workspace_id", ws).single();
    expect(Number(u.data!.llm_usd)).toBeCloseTo(0.01);
    expect(Number(u.data!.apify_usd)).toBeGreaterThan(0);
    expect(u.data!.estimated).toBe(true);
    await admin.from("usage_monthly").update({ llm_usd: 1.5, apify_usd: 0 }).eq("workspace_id", ws);
    const { data: before } = await admin.from("business_profiles").select("version").eq("workspace_id", ws).single();
    expect(await startProfile(admin, who, "demo.koc")).toMatchObject({ ok: false, error: "budget" });
    expect((await admin.from("business_profiles").select("version").eq("workspace_id", ws).single()).data!.version).toBe(before!.version);
    await admin.from("workspaces").delete().eq("id", ws);
  });

  it("YZ anahtarı yoksa (claude, not_configured) ayırma tam iade: llm_usd 0, fallback", async () => {
    vi.stubEnv("AI_SOURCE", "claude");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    try {
      const { userId, ws } = await mk("f");
      expect(await startProfile(admin, { userId, ws }, "demo.koc")).toMatchObject({ ok: true, draft: "fallback" });
      const u = await admin.from("usage_monthly").select("llm_usd").eq("workspace_id", ws).single();
      expect(Number(u.data!.llm_usd)).toBe(0);
      await admin.from("workspaces").delete().eq("id", ws);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("D1: YZ taslağı global günlük sigortaya da girer (önce ayırma); istek çıkmadıysa global de geri (D2: profil birimi 0,0026)", async () => {
    expect(COST_PROFILE_USD).toBe(0.0026);
    const llm: number[] = [];
    const orig = usage.globalReserve.bind(usage);
    const origAdd = usage.globalAdd.bind(usage);
    const r1 = vi.spyOn(usage, "globalReserve").mockImplementation(async (a, usd, ...rest) => (usd === LLM_DRAFT_EST_USD && llm.push(usd), orig(a, usd, ...rest)));
    const r2 = vi.spyOn(usage, "globalAdd").mockImplementation(async (a, usd, ...rest) => (Math.abs(usd) === LLM_DRAFT_EST_USD && llm.push(usd), origAdd(a, usd, ...rest)));
    try {
      const a = await mk("g");
      expect(await startProfile(admin, a, "demo.koc")).toMatchObject({ ok: true, draft: "ready" });
      expect(llm).toEqual([LLM_DRAFT_EST_USD]); // fixture YZ: gerçek = tahmin, düzeltme yok
      llm.length = 0;
      vi.stubEnv("AI_SOURCE", "claude");
      vi.stubEnv("ANTHROPIC_API_KEY", "");
      const b = await mk("h");
      expect(await startProfile(admin, b, "demo.koc")).toMatchObject({ ok: true, draft: "fallback" });
      expect(llm.reduce((x, y) => x + y, 0)).toBeCloseTo(0, 9); // ayır + iade (not_configured)
      expect(llm).toHaveLength(2);
      for (const ws of [a.ws, b.ws]) await admin.from("workspaces").delete().eq("id", ws);
    } finally {
      vi.unstubAllEnvs();
      r1.mockRestore();
      r2.mockRestore();
    }
  });

  it("günde 5 profil başlatma: 6.sı daily", async () => {
    const { userId, ws } = await mk("e");
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await startProfile(admin, { userId, ws }, "gizli.hesap"));
    expect(results.slice(0, 5).every((r) => r.ok)).toBe(true);
    expect(results[5]).toMatchObject({ ok: false, error: "daily" });
    await admin.from("workspaces").delete().eq("id", ws);
  });

  it("geçersiz kullanıcı adı ve profilsiz alan yazma", async () => {
    expect(await startProfile(admin, { userId: uA, ws: wsA }, "instagram.com/p/abc")).toMatchObject({ ok: false, error: "invalid" });
    const { userId, ws } = await mk("c");
    expect(await updateField(admin, { userId, ws }, "price", { band: 1 })).toMatchObject({ ok: false, error: "no_profile" });
    await admin.from("workspaces").delete().eq("id", ws);
  });
});
