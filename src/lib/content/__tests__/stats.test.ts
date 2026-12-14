import { describe, expect, it } from "vitest";
import { scoreOwnPosts } from "../score";
import { followerRate, summary30d, topPosts, type ContentRow } from "../stats";
import { zernioFixtureFetcher } from "../zernio-fixture";
import type { DailyMetrics } from "../types";

const NOW = new Date("2026-11-23T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const row = (id: string, days: number, o: Partial<ContentRow> = {}): ContentRow => ({
  externalId: id, permalink: null, mediaType: "REELS", postedAt: ago(days), thumbnailUrl: null,
  views: 100, reach: 80, likes: 10, comments: 2, saves: 1, shares: 1, outlierRatio: 1, ...o,
});
const day = (d: number, o: Partial<DailyMetrics> = {}): DailyMetrics => ({
  date: ago(d).slice(0, 10), reach: 100, views: 200, accountsEngaged: 10, totalInteractions: 12,
  followsAndUnfollows: 2, followerCount: 500, profileLinksTaps: 1, ...o,
});

describe("summary30d", () => {
  it("30 gün penceresi, hesap günlüğünden izlenme/erişim", () => {
    const rows = [row("a", 1, { outlierRatio: 3 }), row("b", 10), row("c", 40, { outlierRatio: 9 }), row("d", 5, { mediaType: "IMAGE" })];
    const daily = [day(1), day(2), day(45)];
    const s = summary30d(rows, daily, NOW);
    expect(s.views).toBe(400);
    expect(s.reach).toBe(200);
    expect(s.likes).toBe(30);
    expect(s.reelsCount).toBe(2);
    expect(s.highlights).toBe(1);
    expect(s.followerDelta).toBe(4);
  });
  it("günlük yoksa gönderi toplamına düşer; takipçi verisi yoksa null", () => {
    const s = summary30d([row("a", 1), row("b", 2)], [day(1, { views: null, reach: null, followsAndUnfollows: null })], NOW);
    expect(s.views).toBe(200);
    expect(s.followerDelta).toBeNull();
  });
});

describe("topPosts", () => {
  it("kata göre ilk 5, kat'ı olmayan girmez", () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(`p${i}`, i + 1, { outlierRatio: i + 1 }));
    rows.push(row("x", 1, { outlierRatio: null }));
    const top = topPosts(rows);
    expect(top.map((r) => r.externalId)).toEqual(["p6", "p5", "p4", "p3", "p2"]);
  });
});

describe("followerRate", () => {
  it("net takipçi / erişim", () => {
    expect(followerRate([day(1), day(2)], 500, NOW)).toBeCloseTo(4 / 200);
  });
  it("<100 takipçi, veri yok ya da erişim 0 -> null", () => {
    expect(followerRate([day(1)], 87, NOW)).toBeNull();
    expect(followerRate([day(1)], null, NOW)).toBeNull();
    expect(followerRate([day(1, { followsAndUnfollows: null })], 500, NOW)).toBeNull();
    expect(followerRate([day(1, { reach: 0 })], 500, NOW)).toBeNull();
  });
});

describe("scoreOwnPosts (src/lib/scoring)", () => {
  it("full fixture: patlayan Reel outlier, geri kalanlar değil", async () => {
    process.env.CONTENT_FIXTURE_SCENARIO = "full";
    const r = await zernioFixtureFetcher.fetchOwn({ externalAccountId: "x" });
    const scored = scoreOwnPosts(r.posts, r.profile.followersCount);
    expect(scored).toHaveLength(r.posts.length);
    const outliers = scored.filter((s) => s.isOutlier);
    expect(outliers.length).toBe(1);
    expect(outliers[0].outlierRatio).toBeGreaterThan(2);
    delete process.env.CONTENT_FIXTURE_SCENARIO;
  });
});

describe("safeHttpsUrl ve görünüm", () => {
  it("yalnız https: kabul edilir", async () => {
    const { safeHttpsUrl } = await import("../url");
    expect(safeHttpsUrl("https://www.instagram.com/reel/X/")).toBe("https://www.instagram.com/reel/X/");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "http://x.test/a", "//x.test/a", "not a url", "", null, undefined]) {
      expect(safeHttpsUrl(bad as string | null)).toBeNull();
    }
  });
  it("buildContentView: https dışı permalink/thumbnail düşer, kat sırası korunur", async () => {
    const { buildContentView } = await import("../view");
    const item = (id: string, ratio: number, permalink: string, thumb: string) => ({
      external_id: id, permalink, media_type: "REELS" as const, posted_at: ago(2), thumbnail_url: thumb,
      views: 10, reach: 5, likes: 1, comments: 0, saves: 0, shares: 0, outlier_ratio: String(ratio),
    });
    const v = buildContentView(
      { id: "c", username: "u", status: "active", last_error: null, last_run_at: ago(0) },
      [item("a", 2, "javascript:alert(1)", "data:image/png;base64,xx"), item("b", 5, "https://www.instagram.com/reel/B/", "https://cdn.example.test/b.jpg")],
      [],
      NOW,
    );
    expect(v.top.map((t) => t.externalId)).toEqual(["b", "a"]);
    expect(v.top[1].permalink).toBeNull();
    expect(v.top[1].thumbnailUrl).toBeNull();
    expect(v.top[0].permalink).toBe("https://www.instagram.com/reel/B/");
  });
});
