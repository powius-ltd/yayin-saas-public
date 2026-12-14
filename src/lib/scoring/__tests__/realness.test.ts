import { describe, expect, it } from "vitest";
import { accountRealness, finalRank, medianCommentRatio, postRealness, scorePosts } from "..";
import type { ScorePost, SeriesPoint } from "..";

const NOW = new Date("2026-11-23T12:00:00Z");
const DAY = 86_400_000;
const ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();
const day = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString().slice(0, 10);
const F = 3000;

// Organik: ER ~0,025, değişken beğeni, yorum ~%3
const organic = (): ScorePost[] =>
  Array.from({ length: 12 }, (_, i) => {
    const likes = Math.round(75 * (0.6 + ((i * 7) % 10) / 12));
    return { id: `o${i}`, format: "image", postedAt: ago(i + 4), likes, comments: Math.max(1, Math.round(likes * 0.03)), views: null };
  });
const flat = (n: number, start = 3000, g = 0.003): SeriesPoint[] =>
  Array.from({ length: n }, (_, i) => ({ observedOn: day(n - 1 - i), followers: Math.round(start * Math.exp(g * i)) }));
const base = { followers: F, follows: 300, postsCount: 120, bioEmpty: false, now: NOW };

describe("accountRealness", () => {
  it("organik örnek >= 70", () => {
    const r = accountRealness({ ...base, posts: organic(), series: flat(8) });
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.band).toBe("good");
    expect(r.unjustifiedJumps).toBe(0);
  });

  const jumpSeries = (): SeriesPoint[] => {
    const s = flat(8);
    return s.map((p, i) => (i >= 5 ? { ...p, followers: p.followers * 2 } : p));
  };

  it("haksız sıçrama + düşük ER -> <= 40", () => {
    const sketchy: ScorePost[] = Array.from({ length: 12 }, (_, i) => ({
      id: `s${i}`, format: "image", postedAt: ago(i + 4), likes: 5, comments: 0, views: null,
    }));
    const r = accountRealness({ ...base, posts: sketchy, series: jumpSeries() });
    expect(r.unjustifiedJumps).toBe(1);
    expect(r.z1).toBeLessThan(-2);
    expect(r.score).toBeLessThanOrEqual(40);
    expect(r.band).toBe("bad");
  });

  it("haklı sıçrama (önceki 7 günde kat>=5) cezasız", () => {
    // sıçrama 5. noktada = day(2); 1 gün önce kat>=5 patlama
    const posts = [...organic(), { id: "boom", format: "image", postedAt: ago(3), likes: 900, comments: 20, views: null } as ScorePost];
    const sc = scorePosts(posts, { followers: F, now: NOW });
    expect(sc[sc.length - 1].kat).toBeGreaterThanOrEqual(5);
    const justified = accountRealness({ ...base, posts, series: jumpSeries() });
    expect(justified.unjustifiedJumps).toBe(0);
    expect(justified.parts.s4).toBe(1);
    const unjustified = accountRealness({ ...base, posts: organic(), series: jumpSeries() });
    expect(unjustified.unjustifiedJumps).toBe(1);
    expect(unjustified.parts.s4).toBeCloseTo(0.65);
  });

  it("seri < 4 nokta -> s4 = 0,7 + lowConfidence", () => {
    const r = accountRealness({ ...base, posts: organic(), series: flat(3) });
    expect(r.parts.s4).toBe(0.7);
    expect(r.lowConfidence).toBe(true);
  });

  it("tekdüze σ -> s5 < 1", () => {
    const same: ScorePost[] = Array.from({ length: 12 }, (_, i) => ({
      id: `u${i}`, format: "image", postedAt: ago(i + 4), likes: 75, comments: 2, views: null,
    }));
    expect(accountRealness({ ...base, posts: same, series: flat(8) }).parts.s5).toBeLessThan(1);
    expect(accountRealness({ ...base, posts: organic(), series: flat(8) }).parts.s5).toBe(1);
  });

  it("s6: takip/takipçi, az gönderi, boş bio", () => {
    const r = accountRealness({ ...base, follows: 6000, postsCount: 3, bioEmpty: true, posts: organic(), series: flat(8) });
    expect(r.parts.s6).toBeCloseTo(1 - 0.34 * 3);
  });
});

describe("postRealness + finalRank", () => {
  const posts = organic();
  const scores = scorePosts(posts, { followers: F, now: NOW });
  const med = medianCommentRatio(posts);

  it("tutarlı gönderi yüksek, bayraksız", () => {
    const r = postRealness(scores[3], 85, { post: posts[3], medCommentRatio: med });
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.flags).not.toContain("suspicious");
  });

  it("şüpheli (<45) ve gizli (<30) bayrakları", () => {
    // z çok yüksek + kalite 0 reels, hesap düşük, yorum oranı aykırı
    const reel: ScorePost = { id: "r", format: "reels", postedAt: ago(5), likes: 0, comments: 0, views: 500_000 };
    const ps = { ...scorePosts([reel, ...Array.from({ length: 8 }, (_, i) => ({ ...reel, id: `b${i}`, postedAt: ago(6 + i), views: 800, likes: 30 }))], { followers: F, now: NOW })[0] };
    expect(ps.quality).toBe(0);
    const r = postRealness(ps, 10, { post: reel, medCommentRatio: med });
    expect(r.score).toBeLessThan(45);
    expect(r.flags).toContain("suspicious");
    const low = postRealness({ ...ps, z: 9 }, 0, { post: { ...reel, likes: 1, comments: 50 }, medCommentRatio: med });
    expect(low.score).toBeLessThan(30);
    expect(low.flags).toContain("hidden");
  });

  it("erken + düşük güven bayrağı", () => {
    const r = postRealness({ ...scores[0], decision: "early" }, 80);
    expect(r.flags).toEqual(expect.arrayContaining(["early", "low_conf"]));
  });

  it("finalRank: G_p=100 aynı, G_p=0 yarıya iner", () => {
    expect(finalRank(0.8, 100)).toBeCloseTo(0.8);
    expect(finalRank(0.8, 0)).toBeCloseTo(0.4);
  });
});
