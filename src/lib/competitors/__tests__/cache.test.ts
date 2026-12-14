import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { apifyFixtureProfiles } from "../apify-fixture";
import { apifyProfiles } from "../apify";
import { getAccounts, getPoolPrior } from "../cache";
import { CompetitorFetchError, type ProfileSource } from "../types";
import { COST_PROFILE_USD, USAGE_CAP_USD, usage } from "@/lib/billing/usage";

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

(env ? describe : describe.skip)("ortak önbellek (yerel DB)", () => {
  let admin: SupabaseClient;
  const wsIds: string[] = [];
  const name = `cache_${Date.now()}`.slice(0, 28);
  const ws = async () => {
    const { data, error } = await admin.from("workspaces").insert({ name: "cache-test" }).select("id").single();
    if (error) throw error;
    wsIds.push(data.id);
    return data.id as string;
  };
  const counting = () => {
    const fetchProfiles = vi.fn((u: string[]) => apifyFixtureProfiles.fetchProfiles(u));
    return { fetchProfiles } as ProfileSource & { fetchProfiles: ReturnType<typeof vi.fn> };
  };
  const t0 = new Date();
  const tag = Date.now().toString(36).slice(-6);
  // Paralel test dosyaları önbelleği paylaşır: bu dosya kendi (çalışmaya özgü) hesap adlarını kullanır.
  const [a1, a2, a3, a4, a5] = ["a1", "a2", "a3", "a4", "a5"].map((n) => `cch${n}.${tag}`);

  beforeAll(() => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  });
  afterAll(async () => {
    await admin.from("ig_accounts").delete().in("username", [name, a1, a2, a3, a4, a5]);
    for (const id of wsIds) await admin.from("workspaces").delete().eq("id", id);
  });

  it("aynı ad iki workspace'ten: 1 çekim; ikinci gerçek $0 ama defterde tahmini yazılı", async () => {
    const [a, b] = [await ws(), await ws()];
    const src = counting();
    const r1 = await getAccounts(admin, [a1, a2], a, { now: t0, source: src });
    expect(src.fetchProfiles).toHaveBeenCalledTimes(1);
    expect(src.fetchProfiles.mock.calls[0][0]).toEqual([a1, a2]); // tek toplu çağrı
    expect(r1.fetched).toHaveLength(2);
    expect(r1.costUsd).toBeCloseTo(2 * COST_PROFILE_USD);
    expect(Object.keys(r1.accounts)).toHaveLength(2);
    expect(r1.accounts[a1].posts).toHaveLength(12);

    const r2 = await getAccounts(admin, [a2, a1], b, { now: new Date(t0.getTime() + 60_000), source: src });
    expect(src.fetchProfiles).toHaveBeenCalledTimes(1); // ikinci çekim yok
    expect(r2.costUsd).toBe(0);
    expect(r2.cached).toHaveLength(2);
    expect(r2.accounts[a1].followers).toBeGreaterThan(0);
    // yan kanal: isabette de tahmini maliyet B'nin defterinde
    const sb = await usage.state(admin, b, new Date(t0.getTime() + 60_000));
    expect(sb.apifyUsd).toBeCloseTo(2 * COST_PROFILE_USD);
    expect(sb.estimated).toBe(true);
  });

  it("6. gün yeniden çeker; gönderi birikimli (first_seen_at korunur), haftada 1 seri noktası", async () => {
    const w = await ws();
    const src = counting();
    await getAccounts(admin, [a3], w, { now: t0, source: src });
    const { data: before } = await admin.from("ig_posts").select("external_id, first_seen_at").eq("username", a3);
    await getAccounts(admin, [a3], w, { now: new Date(t0.getTime() + 4 * 86_400_000), source: src });
    expect(src.fetchProfiles).toHaveBeenCalledTimes(1); // 4. gün hâlâ taze
    const day6 = new Date(t0.getTime() + 6 * 86_400_000);
    await getAccounts(admin, [a3], w, { now: day6, source: src });
    expect(src.fetchProfiles).toHaveBeenCalledTimes(2);
    const { data: after } = await admin.from("ig_posts").select("external_id, first_seen_at").eq("username", a3);
    const first = new Map(before!.map((p) => [p.external_id, p.first_seen_at]));
    for (const p of after!) if (first.has(p.external_id)) expect(p.first_seen_at).toBe(first.get(p.external_id));
    const { data: series } = await admin.from("ig_follower_series").select("observed_on").eq("username", a3);
    expect(series!.length).toBeGreaterThanOrEqual(1);
    expect(series!.length).toBeLessThanOrEqual(2);
  });

  it("bulunamayan ad missing; 90 günden eski gönderi temizlenir", async () => {
    const w = await ws();
    const r = await getAccounts(admin, ["yok_biri"], w, { now: t0 });
    expect(r.missing).toEqual(["yok_biri"]);
    await admin.from("ig_accounts").upsert({ username: name, followers: 100, last_fetched_at: t0.toISOString() });
    await admin.from("ig_posts").insert({ username: name, external_id: `${name}-old`, posted_at: new Date(t0.getTime() - 120 * 86_400_000).toISOString() });
    const r2 = await getAccounts(admin, [a2], w, { now: t0, source: counting() }); // temizlik yalnız çekilen hesaplar için
    expect(r2.accounts[a2]).toBeDefined();
    const stale = { fetchProfiles: async () => ({ accounts: { [name]: { ...(r2.accounts[a2]), username: name } }, missing: [] }) } as ProfileSource;
    await admin.from("ig_accounts").update({ last_fetched_at: new Date(t0.getTime() - 10 * 86_400_000).toISOString() }).eq("username", name);
    await getAccounts(admin, [name], w, { now: t0, source: stale });
    const { data } = await admin.from("ig_posts").select("external_id").eq("username", name).eq("external_id", `${name}-old`);
    expect(data).toHaveLength(0);
  });

  it("estimated bayrağı isabetten bağımsız (gerçek modda da); bütçe kapısı çağrıdan önce", async () => {
    vi.stubEnv("COMPETITOR_SOURCE", "apify"); // yalnız bayrak/kapı davranışı; kaynak enjekte, ağ yok
    try {
      const [a, b] = [await ws(), await ws()];
      const src = counting();
      await getAccounts(admin, [a4], a, { now: t0, source: src }); // ıska
      await getAccounts(admin, [a4], b, { now: t0, source: src }); // isabet
      expect((await usage.state(admin, a, t0)).estimated).toBe(false);
      expect((await usage.state(admin, b, t0)).estimated).toBe(false); // isabet bayrağı değiştirmez
      expect((await usage.state(admin, b, t0)).apifyUsd).toBeCloseTo(COST_PROFILE_USD); // ama tutar yazılı

      const c = await ws();
      await usage.charge(admin, c, { apifyUsd: USAGE_CAP_USD, estimated: false }, t0);
      const s2 = counting();
      await expect(getAccounts(admin, [a5], c, { now: t0, source: s2, guard: true })).rejects.toMatchObject({ code: "budget" });
      expect(s2.fetchProfiles).not.toHaveBeenCalled();
      // kullanıcı tetikli olmayan (cron izleme) giriş tavanda da sürer
      await expect(getAccounts(admin, [a5], c, { now: t0, source: s2 })).resolves.toMatchObject({ fetched: [a5] });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  const failing = (e: Error): ProfileSource => ({ fetchProfiles: vi.fn(async () => { throw e; }) });
  const total = async (w: string) => (await usage.state(admin, w, t0)).totalUsd;

  it("timeout/5xx/store hatasında ayırma KALIR (harcanmış sayılır); istek çıkmadan hatada iade", async () => {
    const w = await ws();
    await expect(getAccounts(admin, [`${a1}.t`], w, { now: t0, guard: true, source: failing(new CompetitorFetchError("timeout", "Fetch timed out")) })).rejects.toMatchObject({ code: "timeout" });
    expect(await total(w)).toBeCloseTo(COST_PROFILE_USD); // aktör arka planda ücret yazabilir: iade yok
    await expect(getAccounts(admin, [`${a2}.t`], w, { now: t0, guard: true, source: failing(new Error("boom")) })).rejects.toThrow();
    expect(await total(w)).toBeCloseTo(2 * COST_PROFILE_USD);
    const w2 = await ws();
    await expect(getAccounts(admin, [`${a1}.t`], w2, { now: t0, guard: true, source: failing(new CompetitorFetchError("failed", "no token", true)) })).rejects.toMatchObject({ code: "failed" });
    expect(await total(w2)).toBe(0); // ağ öncesi hata: tam iade
  });

  it("408 yeniden denemesi kendi ayırmasını alır; ayıramazsa ikinci çağrı yok", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    try {
      const w = await ws();
      await usage.charge(admin, w, { apifyUsd: USAGE_CAP_USD - 1.5 * COST_PROFILE_USD, estimated: true }, t0); // yalnız 1 ayırma sığar
      const real = globalThis.fetch; // Supabase istemcisi de fetch kullanır: yalnız Apify çağrısı sahtelenir
      const f = vi.fn().mockImplementation(async () => new Response("{}", { status: 408 }));
      vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => (String(url).includes("api.apify.com") ? f(url, init) : real(url, init)));
      await expect(getAccounts(admin, [`${a3}.r`], w, { now: t0, guard: true, source: apifyProfiles })).rejects.toMatchObject({ code: "timeout" });
      expect(f).toHaveBeenCalledTimes(1);
      const w2 = await ws(); // yeterli bütçe: 2 çağrı, 2 ayırma
      await expect(getAccounts(admin, [`${a3}.r`], w2, { now: t0, guard: true, source: apifyProfiles })).rejects.toMatchObject({ code: "timeout" });
      expect(f).toHaveBeenCalledTimes(3);
      expect(await total(w2)).toBeCloseTo(2 * COST_PROFILE_USD);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("bulunamayan hesap negatif önbellekte 7 gün; sonra yeniden denenir", async () => {
    const w = await ws();
    const src = counting();
    const name = `yok_${tag}`;
    const r1 = await getAccounts(admin, [name], w, { now: t0, source: src });
    expect(r1.missing).toEqual([name]);
    const r2 = await getAccounts(admin, [name], w, { now: new Date(t0.getTime() + 3 * 86_400_000), source: src });
    expect(r2.missing).toEqual([name]);
    expect(src.fetchProfiles).toHaveBeenCalledTimes(1); // ücretli çağrı tekrarlanmadı
    await getAccounts(admin, [name], w, { now: new Date(t0.getTime() + 8 * 86_400_000), source: src });
    expect(src.fetchProfiles).toHaveBeenCalledTimes(2);
    await admin.from("ig_accounts").delete().eq("username", name);
  });

  it("izlemeye ikinci sert tavan (≥3×cap) ve global günlük sigorta: çağrı yok, budget", async () => {
    const w = await ws();
    await usage.charge(admin, w, { apifyUsd: 3 * USAGE_CAP_USD, estimated: true }, t0);
    const src = counting();
    await expect(getAccounts(admin, [`${a4}.h`], w, { now: t0, source: src })).rejects.toMatchObject({ code: "budget" });
    expect(src.fetchProfiles).not.toHaveBeenCalled();
    const day = new Date("2031-02-01T10:00:00Z"); // yalnız bu test için ayrı gün
    const w2 = await ws();
    await getAccounts(admin, [`${a4}.g1`], w2, { now: day, source: src, globalDailyCap: 0.003 });
    await expect(getAccounts(admin, [`${a4}.g2`], w2, { now: day, source: src, globalDailyCap: 0.003 })).rejects.toMatchObject({ code: "budget" });
    expect(src.fetchProfiles).toHaveBeenCalledTimes(1);
    await admin.from("global_spend").delete().eq("day", "2031-02-01");
  });

  it("D5: sert tavan atomik — eşzamanlı izleme çekimleri 3×cap'i aşamaz (oku-sonra-harca yarışı yok)", async () => {
    const w = await ws();
    await usage.charge(admin, w, { apifyUsd: 3 * USAGE_CAP_USD - 1.5 * COST_PROFILE_USD, estimated: true }, t0); // yalnız 1 profil sığar
    const src = counting();
    const res = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => getAccounts(admin, [`${a5}.r${i}`], w, { now: t0, source: src })));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason?.code === "budget")).toBe(true);
    expect(src.fetchProfiles).toHaveBeenCalledTimes(1);
    expect((await usage.state(admin, w, t0)).totalUsd).toBeLessThanOrEqual(3 * USAGE_CAP_USD + 1e-9);
    await admin.from("ig_accounts").delete().like("username", `${a5}.r%`);
  });

  it("getPoolPrior: önbellek <20 hesapta config önseli", async () => {
    const p = await getPoolPrior(admin, "image", 5000, t0);
    expect(p.sigma0).toBeGreaterThan(0);
  });
});
