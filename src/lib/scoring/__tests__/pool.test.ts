import { describe, expect, it } from "vitest";
import { bandRange, defaultPrior, followerBand, poolPrior } from "..";
import type { PoolAccount } from "..";

const mk = (followers: number, likes: number, n = 5): PoolAccount => ({
  followers,
  posts: Array.from({ length: n }, (_, i) => ({ id: `${i}`, format: "image" as const, postedAt: "2026-11-01T00:00:00Z", likes: likes + i, comments: 0, views: null })),
});

describe("poolPrior", () => {
  it("<20 hesapta config önseli", () => {
    const accs = Array.from({ length: 19 }, () => mk(5000, 50));
    expect(poolPrior("image", 5000, accs)).toEqual(defaultPrior("image", 5000));
  });
  it("≥20 hesapta önbellekten medyan; farklı banttakiler sayılmaz", () => {
    const accs = [...Array.from({ length: 20 }, () => mk(5000, 100)), ...Array.from({ length: 30 }, () => mk(500_000, 9000))];
    const p = poolPrior("image", 5000, accs);
    expect(p.mu0).toBeCloseTo(Math.log(1 + 102) - Math.log(1 + 5000), 1);
    expect(p.mu0).not.toBeCloseTo(defaultPrior("image", 5000).mu0, 1);
    expect(p.sigma0).toBeGreaterThanOrEqual(0.25);
  });
  it("hesapta <3 gönderi hücreye girmez", () => {
    const accs = Array.from({ length: 25 }, () => mk(5000, 100, 2));
    expect(poolPrior("image", 5000, accs)).toEqual(defaultPrior("image", 5000));
  });
  it("bant aralığı", () => {
    const { lo, hi } = bandRange(5000);
    expect(followerBand(lo)).toBe(followerBand(5000));
    expect(followerBand(hi)).toBe(followerBand(5000) + 1);
  });
});
