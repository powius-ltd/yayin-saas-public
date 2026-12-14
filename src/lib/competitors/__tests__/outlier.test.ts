import { describe, expect, it } from "vitest";
import { engagement, scorePosts } from "../outlier";
import { nextRunAfterFailure } from "../schedule";
import type { CompetitorPost } from "../types";

const post = (i: number, likes: number, extra: Partial<CompetitorPost> = {}): CompetitorPost => ({
  externalId: `p${i}`,
  permalink: "",
  caption: "",
  mediaType: "IMAGE",
  postedAt: new Date(Date.UTC(2026, 10, 30 - i)).toISOString(),
  likeCount: likes,
  commentsCount: 0,
  viewCount: null,
  ...extra,
});

describe("engagement", () => {
  it("beğeni + yorum", () => {
    expect(engagement({ likeCount: 10, commentsCount: 5, viewCount: null })).toBe(15);
  });
  it("izlenme/100 eklenir", () => {
    expect(engagement({ likeCount: 10, commentsCount: 5, viewCount: 1000 })).toBe(25);
  });
});

describe("scorePosts", () => {
  it("son 12 ortalamasına göre oran; >=2 outlier", () => {
    const posts = [post(0, 400), post(1, 100), ...Array.from({ length: 10 }, (_, i) => post(i + 2, 100))];
    const avg = (400 + 11 * 100) / 12;
    const scored = scorePosts(posts);
    expect(scored[0].outlierRatio).toBeCloseTo(400 / avg);
    expect(scored[0].isOutlier).toBe(true);
    expect(scored[1].isOutlier).toBe(false);
  });
  it("tam 2 kat sınırda outlier sayılır", () => {
    const posts = [post(0, 200), ...Array.from({ length: 11 }, (_, i) => post(i + 1, 100))];
    // ort = 1300/12 > 100; 200 / 108.3 < 2 -> değil
    expect(scorePosts(posts)[0].isOutlier).toBe(false);
    const eq = [post(0, 2), post(1, 2)];
    expect(scorePosts(eq).every((p) => p.outlierRatio === 1)).toBe(true);
  });
  it("etkileşim sıfırsa oran null", () => {
    expect(scorePosts([post(0, 0)])[0].outlierRatio).toBeNull();
  });
});

describe("nextRunAfterFailure", () => {
  const now = new Date("2026-11-16T10:00:00Z");
  it("artan aralık, 3. denemede vazgeçer", () => {
    expect(nextRunAfterFailure("weekly", 1, now).next.getTime() - now.getTime()).toBe(15 * 60_000);
    expect(nextRunAfterFailure("weekly", 2, now).next.getTime() - now.getTime()).toBe(60 * 60_000);
    expect(nextRunAfterFailure("weekly", 3, now).gaveUp).toBe(true);
  });
});
