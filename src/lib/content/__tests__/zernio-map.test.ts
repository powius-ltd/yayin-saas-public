import { afterEach, describe, expect, it, vi } from "vitest";
import { getContentFetcher, SOURCES } from "../source";
import { mediaTypeOf, mapZernio } from "../zernio-map";
import { fixtureBundle, zernioFixtureFetcher } from "../zernio-fixture";

afterEach(() => vi.unstubAllEnvs());

const NOW = new Date("2026-11-23T10:00:00Z");
const daysAgo = (iso: string) => (Date.parse("2026-11-23") - Date.parse(iso.slice(0, 10))) / 86_400_000;

describe("zernio eşlemesi: full", () => {
  const r = mapZernio(fixtureBundle("full", NOW));
  it("profil ve 14 Reels", () => {
    expect(r.profile).toEqual({ username: "atolyenova_demo", followersCount: 1840 });
    expect(r.posts.filter((p) => p.mediaType === "REELS" && daysAgo(p.postedAt) <= 30)).toHaveLength(14);
    expect(new Set(r.posts.map((p) => p.externalId)).size).toBe(r.posts.length);
    expect(r.posts[0].permalink).toMatch(/^https:\/\/www\.instagram\.com\//);
    expect(r.posts.every((p) => p.avgWatchMs === null)).toBe(true);
  });
  it("görsellerde izlenme null, Reels'te dolu", () => {
    for (const p of r.posts) expect(p.views === null).toBe(p.mediaType === "IMAGE");
  });
  it("30 günlük hesap günlüğü, tarihler bugüne kaydırılır", () => {
    expect(r.daily).toHaveLength(30);
    expect(r.daily.at(-1)!.date).toBe("2026-11-22");
    expect(r.daily[0].date).toBe("2026-10-24");
    const d = r.daily[5];
    expect(d.reach).toBeGreaterThan(0);
    expect(d.views).toBeGreaterThan(0);
    expect(d.followerCount).toBeGreaterThan(1700);
    expect(d.followsAndUnfollows).not.toBeNull();
  });
});

describe("zernio eşlemesi: small ve addon", () => {
  it("small: takipçi metrikleri null, diğerleri dolu", () => {
    const r = mapZernio(fixtureBundle("small", NOW));
    expect(r.profile.followersCount).toBe(87);
    expect(r.daily).toHaveLength(30);
    for (const d of r.daily) {
      expect(d.followsAndUnfollows).toBeNull();
      expect(d.followerCount).toBeNull();
      expect(d.reach).not.toBeNull();
    }
  });
  it("addon: addon_required", () => {
    expect(() => mapZernio(fixtureBundle("addon", NOW))).toThrowError(expect.objectContaining({ code: "addon_required" }));
  });
});

describe("eşleme kenarları", () => {
  it("eksik metrik 0 değil null", () => {
    const r = mapZernio({
      account: { username: "x" },
      analytics: { posts: [{ postId: "1", publishedAt: "2026-11-01T00:00:00Z", mediaType: "REEL", analytics: { reach: 0, impressions: 99 } }] },
      dailyTotals: [{ date: "2026-11-01", metrics: {}, unavailableMetrics: [{ metric: "views" }] }],
    });
    expect(r.posts[0]).toMatchObject({ reach: 0, views: null, likes: null, saves: null, mediaType: "REELS" });
    expect(r.daily[0]).toMatchObject({ views: null, accountsEngaged: null });
  });
  it("kimliksiz gönderi atlanır, açıklama 200'e kısalır", () => {
    const r = mapZernio({
      account: { username: "x" },
      analytics: { posts: [{ postId: "1" }, { postId: "2", publishedAt: "2026-11-01T00:00:00Z", content: "x".repeat(400) }] },
    });
    expect(r.posts).toHaveLength(1);
    expect(r.posts[0].caption).toHaveLength(200);
  });
  it("hata kodları: 401, hasAnalyticsAccess=false, bozuk yanıt", () => {
    expect(() => mapZernio({ error: { status: 401 } })).toThrowError(expect.objectContaining({ code: "unauthorized" }));
    expect(() => mapZernio({ account: {}, analytics: { hasAnalyticsAccess: false } })).toThrowError(expect.objectContaining({ code: "addon_required" }));
    expect(() => mapZernio(null)).toThrowError(expect.objectContaining({ code: "failed" }));
  });
  it("mediaType eşlemesi", () => {
    expect(["Reel", "VIDEO", "image", "CAROUSEL_ALBUM", "story", null].map(mediaTypeOf)).toEqual(["REELS", "VIDEO", "IMAGE", "CAROUSEL", null, null]);
  });
});

describe("kaynak seçimi", () => {
  it("varsayılan zernio-fixture; bilinmeyen ad da fixture", () => {
    expect(getContentFetcher()).toBe(SOURCES["zernio-fixture"]);
    vi.stubEnv("CONTENT_SOURCE", "yok");
    expect(getContentFetcher()).toBe(SOURCES["zernio-fixture"]);
  });
  it("meta not_configured atar; senaryo ortamdan gelir", async () => {
    vi.stubEnv("CONTENT_SOURCE", "meta");
    await expect(getContentFetcher().fetchOwn({ externalAccountId: null })).rejects.toMatchObject({ code: "not_configured" });
    vi.stubEnv("CONTENT_FIXTURE_SCENARIO", "addon");
    await expect(zernioFixtureFetcher.fetchOwn({ externalAccountId: null })).rejects.toMatchObject({ code: "addon_required" });
    vi.stubEnv("CONTENT_FIXTURE_SCENARIO", "small");
    expect((await zernioFixtureFetcher.fetchOwn({ externalAccountId: null })).profile.followersCount).toBe(87);
  });
});
