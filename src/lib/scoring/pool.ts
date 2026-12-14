import { MAD_SCALE, POOL_BAND_PER_DECADE, POOL_MIN_ACCOUNTS, POOL_MIN_POSTS, Q_BAR, SIGMA_FLOOR } from "./config";
import { defaultPrior, engagementM } from "./outlier";
import { mad, median } from "./stats";
import type { PostFormat, Prior, ScorePost } from "./types";

export type PoolAccount = { followers: number; posts: ScorePost[] };

export function followerBand(followers: number): number {
  return Math.floor(POOL_BAND_PER_DECADE * Math.log10(Math.max(followers, 1)));
}

// Bandın takipçi aralığı [lo, hi) (önbellek sorgusu için).
export function bandRange(followers: number): { lo: number; hi: number } {
  const b = followerBand(followers);
  return { lo: Math.ceil(10 ** (b / POOL_BAND_PER_DECADE)), hi: Math.ceil(10 ** ((b + 1) / POOL_BAND_PER_DECADE)) };
}

// Hücrede ≥20 hesap varsa önbellekten (hesap medyanlarının medyanı), yoksa config önseli.
export function poolPrior(format: PostFormat, followers: number, accounts: readonly PoolAccount[]): Prior {
  const fallback = defaultPrior(format, followers);
  const band = followerBand(followers);
  const mus: number[] = [];
  const sigmas: number[] = [];
  const qs: number[] = [];
  for (const a of accounts) {
    if (followerBand(a.followers) !== band) continue;
    const ps = a.posts.filter((p) => p.format === format && p.likes != null);
    if (ps.length < POOL_MIN_POSTS) continue;
    const ys = ps.map((p) => Math.log(1 + engagementM(p)) - Math.log(1 + a.followers));
    mus.push(median(ys));
    sigmas.push(MAD_SCALE * mad(ys));
    if (format === "reels") {
      const q = ps.filter((p) => (p.views ?? 0) > 0).map((p) => (p.likes as number) / (p.views as number));
      if (q.length) qs.push(median(q));
    }
  }
  if (mus.length < POOL_MIN_ACCOUNTS) return fallback;
  return {
    mu0: median(mus),
    sigma0: Math.max(median(sigmas), SIGMA_FLOOR),
    qBar: qs.length >= POOL_MIN_ACCOUNTS ? median(qs) : Q_BAR,
  };
}
