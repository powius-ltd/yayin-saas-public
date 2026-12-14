import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import sample from "../fixtures/apify/reels/sample.json";
import { apifyReels, pickReels, REEL_PINNED_MAX, reelRequestSize, shortCodeOf, type ReelSource } from "../reels";
import { enrichReels } from "../enrich";
import { COST_REEL_USD } from "@/lib/billing/usage";
import type { V2Post } from "../types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const post = (code: string, format: V2Post["format"] = "reels", path = "reel"): V2Post => ({
  externalId: `id-${code}`, permalink: `https://www.instagram.com/${path}/${code}/`, caption: "", hashtags: [], format,
  postedAt: "2026-12-01T00:00:00.000Z", likes: 10, likesHidden: false, comments: 1, views: null,
});

// Sahte service rolü istemcisi: rpc kararları sırayla verilir; ig_posts güncellemeleri kaydedilir.
function fakeAdmin(rpc: Record<string, boolean[]> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const updates: { views: number; id: string }[] = [];
  const admin = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      const q = rpc[fn];
      return { data: q && q.length ? q.shift() : true, error: null };
    }),
    from: () => ({ update: (v: { views: number }) => ({ eq: async (_c: string, id: string) => (updates.push({ views: v.views, id }), { error: null }) }) }),
  } as unknown as SupabaseClient;
  return { admin, calls, updates };
}

const source = (items: unknown[] | Error): ReelSource & { fetchReels: ReturnType<typeof vi.fn> } => ({
  fetchReels: vi.fn(async () => {
    if (items instanceof Error) throw items;
    return items;
  }),
});

describe("Reels zenginleştirme: saf parçalar", () => {
  it("N = K + sabit payı (en çok 3)", () => {
    expect(REEL_PINNED_MAX).toBe(3);
    expect(reelRequestSize(12)).toBe(15);
    expect(reelRequestSize(4)).toBe(7);
  });

  it("shortCode permalink'ten (/p/, /reel/, /tv/)", () => {
    expect(shortCodeOf("https://www.instagram.com/p/DgakpIDoPGo/")).toBe("DgakpIDoPGo");
    expect(shortCodeOf("https://www.instagram.com/reel/EF-nt16_DKm/")).toBe("EF-nt16_DKm");
    expect(shortCodeOf("https://www.instagram.com/tv/abc_1/?x=1")).toBe("abc_1");
    expect(shortCodeOf("https://example.com/")).toBeNull();
  });

  it("sabitler 'son K' dışında; son K zamana göre, izlenme videoPlayCount'tan", () => {
    // Örnek (canlı biçim): 3 sabit 2022 + 3 yeni 2026-12, karışık sırada.
    const r = pickReels(sample, 2);
    expect(r.pinned.map((x) => x.shortCode).sort()).toEqual(["CZ91r2VgjMS", "CZT2V87p_qT", "CmE6Fs_oqt1"]);
    expect(r.latest.map((x) => x.shortCode)).toEqual(["DgkzwWhqYXW", "DgfqJX6qAV9"]); // en yeni 2; 12-01 dışarıda
    expect(r.latest[0].views).toBe(285119);
    // K tüm sabit-dışılardan büyükse hepsi
    expect(pickReels(sample, 12).latest).toHaveLength(3);
  });

  it("izlenmesi olmayan / kodsuz öğe atlanır", () => {
    const r = pickReels([{ shortCode: "a", timestamp: "2026-12-01T00:00:00Z", videoPlayCount: null }, { timestamp: "2026-12-01T00:00:00Z", videoPlayCount: 5 }], 4);
    expect(r.latest).toEqual([]);
  });
});

describe("enrichReels", () => {
  const items = [
    { shortCode: "PIN1", isPinned: true, timestamp: "2022-01-01T00:00:00Z", videoPlayCount: 9_000_000 },
    { shortCode: "AAA", isPinned: false, timestamp: "2026-12-05T00:00:00Z", videoPlayCount: 500 },
    { shortCode: "BBB", isPinned: false, timestamp: "2026-12-04T00:00:00Z", videoPlayCount: 700 },
    { shortCode: "ZZZ", isPinned: false, timestamp: "2026-12-03T00:00:00Z", videoPlayCount: 900 }, // profilde yok
  ];

  it("shortCode eşleşen profil gönderisine views yazar (ig_posts + bellek), N=K+3 ister, N×birim ayırır", async () => {
    const { admin, calls, updates } = fakeAdmin();
    const src = source(items);
    const posts = [post("AAA"), post("BBB", "reels", "p"), post("PIN1"), post("IMG", "image", "p")];
    const out = await enrichReels(admin, { ws: "w", username: "u", posts, k: 4, source: src, estimated: true });
    expect(src.fetchReels).toHaveBeenCalledWith("u", 7, expect.objectContaining({ beforeRetry: expect.any(Function) }));
    expect(out).toMatchObject({ ok: true, matched: 3 });
    expect(posts.map((p) => p.views)).toEqual([500, 700, 9_000_000, null]);
    expect(updates.sort((a, b) => a.id.localeCompare(b.id))).toEqual([{ views: 500, id: "id-AAA" }, { views: 700, id: "id-BBB" }, { views: 9_000_000, id: "id-PIN1" }]);
    const reserve = calls.find((c) => c.fn === "usage_reserve")!;
    expect(reserve.args.p_apify).toBeCloseTo(7 * COST_REEL_USD);
    expect(reserve.args.p_cap).toBe(1.5); // izlemede de aylık tavan (guard yolu)
    expect(calls[0].fn).toBe("global_spend_reserve"); // global sigorta önce
  });

  it("ayırma reddinde çağrı yok, views null kalır, kod budget", async () => {
    const { admin, calls } = fakeAdmin({ usage_reserve: [false] });
    const src = source(items);
    const posts = [post("AAA")];
    expect(await enrichReels(admin, { ws: "w", username: "u", posts, k: 4, source: src, estimated: true })).toEqual({ ok: false, code: "budget" });
    expect(src.fetchReels).not.toHaveBeenCalled();
    expect(posts[0].views).toBeNull();
    expect(calls.some((c) => c.fn === "global_spend_add" && (c.args.p_usd as number) < 0)).toBe(true); // global ayırma geri
  });

  it("global sigorta reddinde çağrı yok", async () => {
    const { admin } = fakeAdmin({ global_spend_reserve: [false] });
    const src = source(items);
    expect(await enrichReels(admin, { ws: "w", username: "u", posts: [post("AAA")], k: 4, source: src, estimated: true })).toEqual({ ok: false, code: "budget" });
    expect(src.fetchReels).not.toHaveBeenCalled();
  });

  it("kaynak hatası fırlatmaz: kod döner, views null, uyarı loglanır", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { admin } = fakeAdmin();
    const posts = [post("AAA")];
    const { CompetitorFetchError } = await import("../types");
    expect(await enrichReels(admin, { ws: "w", username: "u", posts, k: 4, source: source(new CompetitorFetchError("rate_limited", "x")), estimated: true })).toEqual({ ok: false, code: "rate_limited" });
    expect(posts[0].views).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("reel_enrich"), "rate_limited");
    warn.mockRestore();
  });

  it("istek hiç çıkmadıysa (token yok) ayırma iade edilir", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { admin, calls } = fakeAdmin();
    const { CompetitorFetchError } = await import("../types");
    await enrichReels(admin, { ws: "w", username: "u", posts: [post("AAA")], k: 4, source: source(new CompetitorFetchError("failed", "no token", true)), estimated: true });
    expect(calls.some((c) => c.fn === "usage_add" && (c.args.p_apify as number) < 0)).toBe(true);
    expect(calls.some((c) => c.fn === "global_spend_add" && (c.args.p_usd as number) < 0)).toBe(true);
  });

  it("profilde Reels yoksa çağrı ve ayırma yok", async () => {
    const { admin, calls } = fakeAdmin();
    const src = source(items);
    expect(await enrichReels(admin, { ws: "w", username: "u", posts: [post("IMG", "image", "p")], k: 4, source: src, estimated: true })).toEqual({ ok: true, matched: 0, costUsd: 0 });
    expect(src.fetchReels).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });
});

describe("apifyReels (gerçek kaynak, sahte fetch)", () => {
  it("doğru aktör ve girdi; 429'da kancasız tekrar yok", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const f = vi.fn().mockImplementation(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", f);
    await expect(apifyReels.fetchReels("u", 7)).rejects.toMatchObject({ code: "rate_limited" });
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toContain("apify~instagram-reel-scraper/run-sync-get-dataset-items");
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ username: ["u"], resultsLimit: 7 });
  });

  it("kanca reddederse tekrar yok; kabul ederse tek tekrar", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const f = vi.fn().mockImplementation(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", f);
    await expect(apifyReels.fetchReels("u", 7, { beforeRetry: async () => false })).rejects.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(1);
    await expect(apifyReels.fetchReels("u", 7, { beforeRetry: async () => true })).rejects.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("başarılı yanıt dizi döner; dizi değilse boş", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(sample), { status: 200 })));
    expect(await apifyReels.fetchReels("u", 6)).toHaveLength(6);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    expect(await apifyReels.fetchReels("u", 6)).toEqual([]);
  });
});
