import { afterEach, describe, expect, it, vi } from "vitest";
import { metaFetcher } from "../meta";
import { SOURCES } from "../source";
import { collectBundle, zernioFetcher, ZERNIO_BASE } from "../zernio";
import { fixtureBundle } from "../zernio-fixture";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const KEY = "sk_" + "a".repeat(64);
const NOW = new Date("2026-11-23T10:00:00Z");
const conn = { externalAccountId: "acc_1", username: "demo", sinceDays: 3 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// Zernio'yu taklit eder: adresten uç noktayı ayırıp fixture'dan yanıt üretir.
function fakeZernio(overrides: Record<string, () => Response> = {}) {
  type Day = { date: string; metrics: unknown; unavailableMetrics: unknown };
  const b = fixtureBundle("full", NOW) as unknown as { analytics: unknown; reachSeries: unknown; followerStats: unknown; dailyTotals: Day[] };
  const calls: { url: URL; headers: Record<string, string> }[] = [];
  const fn = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push({ url, headers: init?.headers as Record<string, string> });
    const path = url.pathname.replace("/api/v1", "");
    if (overrides[path]) return overrides[path]();
    if (path === "/analytics") return json(b.analytics);
    if (path === "/analytics/instagram/account-insights") {
      if (url.searchParams.get("metricType") === "time_series") return json(b.reachSeries);
      const day = url.searchParams.get("fromDate");
      const d = b.dailyTotals.find((x) => x.date === day) ?? { metrics: {}, unavailableMetrics: [] };
      return json({ metrics: d.metrics, unavailableMetrics: d.unavailableMetrics });
    }
    if (path === "/accounts/follower-stats") return json(b.followerStats);
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fn);
  return { calls, fn };
}

describe("zernio çekici (sahte fetch)", () => {
  it("adres, Bearer başlığı ve sorgular SPEC'e uygun; 1 günlük döngü", async () => {
    const { calls } = fakeZernio();
    const bundle = await collectBundle(conn, KEY, NOW);
    expect(calls.every((c) => c.url.origin + "/api/v1" === ZERNIO_BASE)).toBe(true);
    expect(calls.every((c) => c.headers.Authorization === `Bearer ${KEY}`)).toBe(true);

    const an = calls.find((c) => c.url.pathname.endsWith("/analytics"))!;
    expect(Object.fromEntries(an.url.searchParams)).toMatchObject({ accountId: "acc_1", platform: "instagram", fromDate: "2026-11-20", limit: "100", page: "1" });

    const series = calls.find((c) => c.url.searchParams.get("metricType") === "time_series")!;
    expect(Object.fromEntries(series.url.searchParams)).toEqual({ accountId: "acc_1", metrics: "reach", fromDate: "2026-11-20", toDate: "2026-11-22", metricType: "time_series" });

    const totals = calls.filter((c) => c.url.searchParams.get("metricType") === "total_value");
    expect(totals.map((c) => c.url.searchParams.get("fromDate"))).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
    for (const c of totals) expect(c.url.searchParams.get("toDate")).toBe(c.url.searchParams.get("fromDate"));
    expect(totals[0].url.searchParams.get("metrics")).not.toContain("reach");

    const fs = calls.find((c) => c.url.pathname.endsWith("/follower-stats"))!;
    expect(fs.url.searchParams.get("accountIds")).toBe("acc_1");
    expect(bundle.dailyTotals).toHaveLength(3);
  });

  it("aralık 90 günle sınırlı", async () => {
    const { calls } = fakeZernio();
    await collectBundle({ ...conn, sinceDays: 500 }, KEY, NOW);
    expect(calls.filter((c) => c.url.searchParams.get("metricType") === "total_value")).toHaveLength(90);
  });

  it("anahtar yoksa not_configured, ağa çıkılmaz", async () => {
    const { fn } = fakeZernio();
    vi.stubEnv("ZERNIO_API_KEY", "");
    await expect(zernioFetcher.fetchOwn(conn)).rejects.toMatchObject({ code: "not_configured" });
    expect(fn).not.toHaveBeenCalled();
  });

  it("uçtan uca: anahtarla fixture yanıtı eşlenir", async () => {
    fakeZernio();
    vi.stubEnv("ZERNIO_API_KEY", KEY);
    const r = await zernioFetcher.fetchOwn({ ...conn, sinceDays: 30 });
    expect(r.profile.username).toBe("demo");
    expect(r.posts.length).toBeGreaterThan(14);
    expect(r.daily.length).toBeGreaterThan(0);
  });

  it.each([
    [401, {}, "unauthorized"],
    [402, { code: "analytics_addon_required" }, "addon_required"],
    [402, { code: "free_tier_exceeded" }, "failed"],
    [403, { requiresAddon: true }, "addon_required"],
    [403, {}, "unauthorized"],
    [429, {}, "rate_limited"],
    [500, {}, "failed"],
  ])("HTTP %i %j -> %s", async (status, body, code) => {
    fakeZernio({ "/analytics": () => json(body, status) });
    await expect(collectBundle(conn, KEY, NOW)).rejects.toMatchObject({ code });
  });

  it("takipçi geçmişi 403 requiresAddon hata değil, null", async () => {
    fakeZernio({ "/accounts/follower-stats": () => json({ requiresAddon: true }, 403) });
    const b = await collectBundle(conn, KEY, NOW);
    expect(b.followerStats).toBeNull();
  });

  it("zaman aşımı ve ağ hatası", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }));
    await expect(collectBundle(conn, KEY, NOW)).rejects.toMatchObject({ code: "timeout" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("net"); }));
    await expect(collectBundle(conn, KEY, NOW)).rejects.toMatchObject({ code: "failed" });
  });
});

describe("kaynak kaydı", () => {
  it("zernio ve meta bağlı; meta not_configured", async () => {
    expect(SOURCES.zernio).toBe(zernioFetcher);
    expect(SOURCES.meta).toBe(metaFetcher);
    await expect(metaFetcher.fetchOwn({ externalAccountId: null })).rejects.toMatchObject({ code: "not_configured" });
  });
});
