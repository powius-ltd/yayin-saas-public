import { describe, expect, it } from "vitest";
import { bandOf, clip, engagementM, mad, median, scorePosts } from "..";
import type { ScorePost } from "..";

const NOW = new Date("2026-11-23T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const img = (i: number, likes: number | null, o: Partial<ScorePost> = {}): ScorePost => ({
  id: `i${i}`, format: "image", postedAt: ago(i + 4), likes, comments: 0, views: null, ...o,
});
const reel = (i: number, views: number, o: Partial<ScorePost> = {}): ScorePost => ({
  id: `r${i}`, format: "reels", postedAt: ago(i + 4), likes: Math.round(views * 0.04), comments: 0, views, ...o,
});
const F = 3000;
const last = <T,>(xs: T[]) => xs[xs.length - 1];

describe("stats", () => {
  it("median / mad / clip", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
    expect(mad([1, 2, 3, 4, 100])).toBe(1);
    expect(clip(5, 0, 1)).toBe(1);
    expect(clip(-1, 0, 1)).toBe(0);
  });
});

describe("scorePosts", () => {
  it("düz 12 + 1 patlama -> outlier", () => {
    const posts = [...Array.from({ length: 12 }, (_, i) => reel(i + 1, 1000)), reel(0, 20_000)];
    const s = last(scorePosts(posts, { followers: F, now: NOW }));
    expect(s.decision).toBe("outlier");
    expect(s.n).toBe(12);
    expect(s.lowConfidence).toBe(false);
    expect(s.kat).toBeCloseTo(20);
    expect(s.band).toBe("red");
    expect(scorePosts(posts, { followers: F, now: NOW })[0].decision).toBe("normal");
  });

  it("n_toplam < 5 -> insufficient", () => {
    const posts = [...Array.from({ length: 3 }, (_, i) => reel(i + 1, 1000)), reel(0, 50_000)];
    const s = last(scorePosts(posts, { followers: F, now: NOW }));
    expect(s.decision).toBe("insufficient");
    expect(s.lowConfidence).toBe(true);
  });

  it("<72 saat -> early, karar dışı", () => {
    const posts = [...Array.from({ length: 12 }, (_, i) => reel(i + 1, 1000)), reel(0, 20_000, { postedAt: ago(1) })];
    const s = last(scorePosts(posts, { followers: F, now: NOW }));
    expect(s.decision).toBe("early");
    expect(s.band).toBe("none");
  });

  it("gizli beğeni tabanda ve kararda yok", () => {
    const flat = Array.from({ length: 12 }, (_, i) => img(i + 1, 100));
    const spike = img(0, 900);
    const clean = last(scorePosts([...flat, spike], { followers: F, now: NOW }));
    const hiddenPosts = Array.from({ length: 6 }, (_, i) => img(i + 20, null));
    const all = scorePosts([...flat, ...hiddenPosts, spike], { followers: F, now: NOW });
    const withHidden = last(all);
    expect(withHidden.n).toBe(12);
    expect(withHidden.z).toBeCloseTo(clean.z);
    expect(all[12].decision).toBe("insufficient");
  });

  it("yorum sınırı 0,3·beğeni", () => {
    expect(engagementM(img(0, 100, { comments: 1000 }))).toBe(100 + 3 * 30);
    expect(engagementM(img(0, 100, { comments: 10 }))).toBe(130);
    expect(engagementM(reel(0, 777))).toBe(777);
  });

  it("n=4 reels -> eşik 3,5 + lowConfidence; n=8'de aynı gönderi 3,0 ile outlier", () => {
    const mid = reel(0, 5400); // z ≈ 3,2
    const n4 = last(scorePosts([...Array.from({ length: 4 }, (_, i) => reel(i + 1, 1000)), mid], { followers: F, now: NOW }));
    expect(n4.n).toBe(4);
    expect(n4.lowConfidence).toBe(true);
    expect(n4.z).toBeGreaterThan(3.0);
    expect(n4.z).toBeLessThan(3.5);
    expect(n4.decision).toBe("normal");
    const n8 = last(scorePosts([...Array.from({ length: 8 }, (_, i) => reel(i + 1, 1000)), mid], { followers: F, now: NOW }));
    expect(n8.n).toBe(8);
    expect(n8.lowConfidence).toBe(false);
    expect(n8.decision).toBe("outlier");
    const big = last(scorePosts([...Array.from({ length: 4 }, (_, i) => reel(i + 1, 1000)), reel(0, 20_000)], { followers: F, now: NOW }));
    expect(big.decision).toBe("outlier");
    expect(big.lowConfidence).toBe(true);
  });

  it("n<3 biçimde tüm biçimler tabanı kullanılır", () => {
    const posts = [...Array.from({ length: 8 }, (_, i) => img(i + 1, 100)), reel(1, 500), reel(0, 40_000)];
    const s = last(scorePosts(posts, { followers: F, now: NOW }));
    expect(s.n).toBe(9);
    expect(s.lowConfidence).toBe(true);
  });

  it("saves/shares verilince sonuç aynı", () => {
    const posts = [...Array.from({ length: 12 }, (_, i) => reel(i + 1, 1000)), reel(0, 20_000)];
    const withExtra = posts.map((p) => ({ ...p, saves: 999, shares: 999 }));
    expect(scorePosts(withExtra, { followers: F, now: NOW })).toEqual(scorePosts(posts, { followers: F, now: NOW }));
  });

  it("reach, quality ve rank hesaplanır; havuz önseli verilebilir", () => {
    const posts = [...Array.from({ length: 12 }, (_, i) => reel(i + 1, 1000)), reel(0, 20_000)];
    const s = last(scorePosts(posts, { followers: F, now: NOW }));
    expect(s.reach).toBeCloseTo(20_000 / F);
    expect(s.quality).toBe(0);
    expect(s.rank).toBeGreaterThan(0.55 * 0.9);
    const p2 = last(scorePosts(posts, { followers: F, now: NOW, prior: { mu0: 0, sigma0: 5 } }));
    expect(p2.z).not.toBeCloseTo(s.z);
  });
});

describe("bandOf", () => {
  it("sınırlar 2 / 5 / 10", () => {
    expect(bandOf(1.99)).toBe("none");
    expect(bandOf(2)).toBe("blue");
    expect(bandOf(4.99)).toBe("blue");
    expect(bandOf(5)).toBe("purple");
    expect(bandOf(9.99)).toBe("purple");
    expect(bandOf(10)).toBe("red");
    expect(bandOf(null)).toBe("none");
  });
});
