import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { levelOf, monthKey, USAGE_CAP_USD, usage } from "../usage";

describe("tavan eşikleri (saf)", () => {
  it("monthKey ve levelOf: %80 warn, %100 full", () => {
    expect(monthKey("2026-11-23T10:00:00Z")).toBe("2026-11-01");
    expect(levelOf(0)).toBe("ok");
    expect(levelOf(USAGE_CAP_USD * 0.79)).toBe("ok");
    expect(levelOf(USAGE_CAP_USD * 0.8)).toBe("warn");
    expect(levelOf(USAGE_CAP_USD)).toBe("full");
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
    return env.API_URL && env.SERVICE_ROLE_KEY && env.ANON_KEY && env.DB_URL ? env : null;
  } catch {
    return null;
  }
}
const env = localEnv();
(env ? describe : describe.skip)("kullanım defteri (yerel DB)", () => {
  let admin: SupabaseClient;
  let ws = "";
  const now = new Date("2026-11-23T10:00:00Z");
  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data, error } = await admin.from("workspaces").insert({ name: "usage-test" }).select("id").single();
    if (error) throw error;
    ws = data.id;
  });
  afterAll(async () => {
    await admin.from("workspaces").delete().eq("id", ws);
  });

  it("boş defter: 0, ok", async () => {
    expect(await usage.state(admin, ws, now)).toMatchObject({ apifyUsd: 0, level: "ok", estimated: false });
    expect(await usage.canSpend(admin, ws, 0.5, now)).toBe(true);
  });
  it("charge birikir, estimated yapışkan, LLM ayrı sütunda ama tavana TOPLAMLA girer", async () => {
    await usage.charge(admin, ws, { apifyUsd: 1.0, estimated: false }, now);
    await usage.charge(admin, ws, { apifyUsd: 0.1, llmUsd: 0.15, estimated: true }, now);
    const s = await usage.state(admin, ws, now);
    expect(s.apifyUsd).toBeCloseTo(1.1);
    expect(s.llmUsd).toBeCloseTo(0.15);
    expect(s.totalUsd).toBeCloseTo(1.25);
    expect(s.estimated).toBe(true);
    expect(s.level).toBe("warn");
  });
  it("tavan aşımında canSpend=false; ay değişince sıfırlanır", async () => {
    expect(await usage.canSpend(admin, ws, 0.25, now)).toBe(true);
    expect(await usage.canSpend(admin, ws, 0.26, now)).toBe(false);
    expect(await usage.canSpend(admin, ws, 0.26, new Date("2026-12-01T00:00:00Z"))).toBe(true);
  });
  it("eşzamanlı 5 charge kaybolmaz", async () => {
    const before = (await usage.state(admin, ws, now)).apifyUsd;
    await Promise.all(Array.from({ length: 5 }, () => usage.charge(admin, ws, { apifyUsd: 0.01, estimated: true }, now)));
    expect((await usage.state(admin, ws, now)).apifyUsd).toBeCloseTo(before + 0.05);
  });

  it("reserve atomik: 10 paralel istek, yalnız tavana sığanlar geçer", async () => {
    const w2 = (await admin.from("workspaces").insert({ name: "usage-race" }).select("id").single()).data!.id as string;
    try {
      const res = await Promise.all(Array.from({ length: 10 }, () => usage.reserve(admin, w2, { apifyUsd: 0.4, estimated: true }, now)));
      expect(res.filter(Boolean)).toHaveLength(3); // 3 × 0,4 = 1,2 ≤ 1,5 < 1,6
      expect((await usage.state(admin, w2, now)).totalUsd).toBeCloseTo(1.2);
      // LLM de aynı toplama girer
      expect(await usage.reserve(admin, w2, { llmUsd: 0.31, estimated: true }, now)).toBe(false);
      expect(await usage.reserve(admin, w2, { llmUsd: 0.3, estimated: true }, now)).toBe(true);
      // ayırmayı bırakma (negatif) tutarı geri verir, 0'ın altına inmez
      await usage.charge(admin, w2, { apifyUsd: -9, estimated: true }, now);
      expect((await usage.state(admin, w2, now)).apifyUsd).toBe(0);
    } finally {
      await admin.from("workspaces").delete().eq("id", w2);
    }
  });
  it("global günlük sigorta atomik: 10 paralel, yalnız sığanlar", async () => {
    const day = new Date("2031-03-01T00:00:00Z");
    const res = await Promise.all(Array.from({ length: 10 }, () => usage.globalReserve(admin, 1, day, 4)));
    expect(res.filter(Boolean)).toHaveLength(4);
    await admin.from("global_spend").delete().eq("day", "2031-03-01");
  });
  it("O3 (0015): globalAdd koşulsuz — tavan üstüne de yazar, tavan üstündeyken iade de geçer, 0'ın altına inmez", async () => {
    const day = new Date("2031-04-01T00:00:00Z");
    expect(await usage.globalReserve(admin, 3, day, 4)).toBe(true);
    expect(await usage.globalReserve(admin, 2, day, 4)).toBe(false); // kapı: sığmaz
    await usage.globalAdd(admin, 2, day); // harcanmış düzeltme: koşulsuz
    const read = async () => Number(((await admin.from("global_spend").select("usd").eq("day", "2031-04-01").single()).data as { usd: number }).usd);
    expect(await read()).toBeCloseTo(5);
    await usage.globalAdd(admin, -0.5, day); // tavan üstündeyken iade
    expect(await read()).toBeCloseTo(4.5);
    await usage.globalAdd(admin, -99, day);
    expect(await read()).toBe(0);
    await admin.from("global_spend").delete().eq("day", "2031-04-01");
  });
  it("D6 (0015): güvenlik tanımlı fonksiyonlarda search_path boş", () => {
    const out = execSync(
      `psql "${env!.DB_URL}" -tAc "select proname || '=' || coalesce(array_to_string(proconfig, ','), '') from pg_proc where pronamespace = 'public'::regnamespace and prosecdef order by 1"`,
      { stdio: ["ignore", "pipe", "pipe"], timeout: 20000 },
    ).toString().trim().split("\n");
    expect(out).toContain('purge_old_dokum=search_path=""');
    expect(out).toContain('global_spend_add=search_path=""');
    expect(out.filter((l) => !l.endsWith('search_path=""'))).toEqual([]);
  });
  it("istemci rolü fonksiyonları çağıramaz", async () => {
    const anon = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    for (const [fn, args] of [
      ["usage_reserve", { p_ws: ws, p_month: "2026-11-01", p_apify: 0, p_llm: 0, p_cap: 99, p_estimated: true }],
      ["usage_add", { p_ws: ws, p_month: "2026-11-01", p_apify: 1, p_llm: 0, p_estimated: true }],
      ["global_spend_reserve", { p_day: "2031-01-01", p_usd: 0, p_cap: 1 }],
      ["rate_check", { p_ws: ws, p_kind: "x", p_limit: 1, p_window: "1 hour" }],
      ["global_spend_add", { p_day: "2031-01-01", p_usd: 5 }],
      ["purge_old_dokum", { p_gun: 0 }],
    ] as const) {
      const { error } = await anon.rpc(fn, args as never);
      expect(error, fn).not.toBeNull();
    }
  });
  it("hız sınırı: günde 5 profil başlatma, 6.sı reddedilir; kind'lar bağımsız", async () => {
    const w3 = (await admin.from("workspaces").insert({ name: "rate-test" }).select("id").single()).data!.id as string;
    try {
      const res = await Promise.all(Array.from({ length: 8 }, () => usage.rateLimit(admin, w3, "profile_start")));
      expect(res.filter(Boolean)).toHaveLength(5);
      expect(await usage.rateLimit(admin, w3, "competitor_add")).toBe(true);
      // rakip başına saatte 2: anahtar başına ayrı sayaç
      expect([await usage.rateLimit(admin, w3, "refetch_one", "a"), await usage.rateLimit(admin, w3, "refetch_one", "a"), await usage.rateLimit(admin, w3, "refetch_one", "a")]).toEqual([true, true, false]);
      expect(await usage.rateLimit(admin, w3, "refetch_one", "b")).toBe(true);
    } finally {
      await admin.from("workspaces").delete().eq("id", w3);
    }
  });
});
