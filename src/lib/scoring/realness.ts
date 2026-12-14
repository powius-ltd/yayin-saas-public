import {
  A1_PENALTY_VALUE, A1_Z_FULL_PENALTY, A3_SCALE, BAND_REAL, CAP_UNJUSTIFIED_LOW_ER, FINAL_RANK_FLOOR, JUMP_MAD_K,
  JUMP_MIN_GROWTH, JUSTIFIED_KAT, JUSTIFIED_WINDOW_DAYS, LOW_CONF_FOLLOWERS, LOW_CONF_HIDDEN_SHARE, LOW_CONF_N,
  LOW_ER_Z, MAD_SCALE, MIN_SERIES, POST_HIDDEN, POST_SUSPICIOUS, POST_W, Q_BAR, Q_Z_SCALE, QUALITY_SMOOTH,
  REAL_PRIOR, REAL_W, REAL_W_SUM, S2_FREE, S2_SPAN, S4_PENALTY, S4_PENALTY_CAP, S4_SHORT_SERIES, S5_SIGMA_FULL,
  S6_FOLLOW_RATIO, S6_MIN_POSTS, S6_PENALTY, S6_SMALL_FOLLOWERS, SK_FREE, SK_SPAN,
} from "./config";
import { engagementM, scorePosts } from "./outlier";
import { clip, mad, median } from "./stats";
import type { PostScore, ScorePost } from "./types";

const DAY = 24 * 3_600_000;

export type RealBand = "good" | "warn" | "bad";
export type SeriesPoint = { observedOn: string; followers: number };
export type RealPrior = { muER: number; sigmaER: number; muCR: number; sigmaCR: number };

export type AccountRealnessInput = {
  posts: ScorePost[];
  followers: number;
  follows: number | null;
  postsCount: number | null;
  bioEmpty: boolean;
  series: SeriesPoint[];
  now: Date | string | number;
  prior?: Partial<RealPrior>;
};

export type AccountRealness = {
  score: number; // 0-100
  parts: { s1: number; s2: number; s4: number; s5: number; s6: number };
  z1: number;
  unjustifiedJumps: number;
  lowConfidence: boolean;
  band: RealBand;
};

export function realBand(score: number): RealBand {
  return score >= BAND_REAL.good ? "good" : score >= BAND_REAL.warn ? "warn" : "bad";
}

// sk(d) = 1 − clip((d−1)/3, 0, 1); d = −z (z<0) | z/2 (z≥0)
function sk(z: number): number {
  const d = z < 0 ? -z : z / 2;
  return 1 - clip((d - SK_FREE) / SK_SPAN, 0, 1);
}

// Takipçi serisinde haksız sıçrama sayısı. Haklı: önceki 7 günde kat≥5 gönderi.
function countUnjustified(series: SeriesPoint[], bigPostTimes: number[]): number {
  const pts = [...series].sort((a, b) => a.observedOn.localeCompare(b.observedOn));
  const g: number[] = [];
  for (let i = 1; i < pts.length; i++) g.push(Math.log(Math.max(pts[i].followers, 1) / Math.max(pts[i - 1].followers, 1)));
  const thr = median(g) + JUMP_MAD_K * MAD_SCALE * mad(g);
  let count = 0;
  g.forEach((gt, i) => {
    if (!(gt > thr && gt > JUMP_MIN_GROWTH)) return;
    const end = new Date(pts[i + 1].observedOn).getTime() + DAY; // gün sonu dahil
    const justified = bigPostTimes.some((t) => t <= end && t >= end - (JUSTIFIED_WINDOW_DAYS + 1) * DAY);
    if (!justified) count++;
  });
  return count;
}

export function accountRealness(inp: AccountRealnessInput): AccountRealness {
  const prior = { ...REAL_PRIOR, ...inp.prior };
  const F = inp.followers;
  const visible = inp.posts.filter((p) => p.likes != null);

  // s1: ER (m/F) medyanı, dilime göre
  const er = visible.map((p) => engagementM(p) / Math.max(F, 1));
  const z1 = er.length ? (Math.log(Math.max(median(er), 1e-9)) - prior.muER) / prior.sigmaER : 0;
  const s1 = er.length ? sk(z1) : 0.5;

  // s2: yorum/beğeni oranı
  const cr = visible.filter((p) => (p.likes ?? 0) > 0).map((p) => p.comments / (p.likes as number));
  const z2 = cr.length ? (Math.log(Math.max(median(cr), 1e-9)) - prior.muCR) / prior.sigmaCR : 0;
  const s2 = cr.length ? 1 - clip((Math.abs(z2) - S2_FREE) / S2_SPAN, 0, 1) : 0.5;

  // s4: takipçi sıçraması
  const shortSeries = inp.series.length < MIN_SERIES;
  let unjustified = 0;
  let s4 = S4_SHORT_SERIES;
  if (!shortSeries) {
    const scores = scorePosts(inp.posts, { followers: F, now: inp.now });
    const big = inp.posts.filter((_, i) => (scores[i].kat ?? 0) >= JUSTIFIED_KAT).map((p) => new Date(p.postedAt).getTime());
    unjustified = countUnjustified(inp.series, big);
    s4 = 1 - Math.min(S4_PENALTY_CAP, S4_PENALTY * unjustified);
  }

  // s5: ham σ (y = ln(1+m) − ln(1+F), dayanıklı)
  const ys = visible.map((p) => Math.log(1 + engagementM(p)) - Math.log(1 + F));
  const s5 = Math.min(1, (MAD_SCALE * mad(ys)) / S5_SIGMA_FULL);

  // s6: profil işaretleri
  const flags =
    Number(inp.follows != null && F > 0 && inp.follows / F > S6_FOLLOW_RATIO && F < S6_SMALL_FOLLOWERS) +
    Number(inp.postsCount != null && inp.postsCount < S6_MIN_POSTS) +
    Number(inp.bioEmpty);
  const s6 = 1 - S6_PENALTY * flags;

  let score = (100 * (REAL_W.s1 * s1 + REAL_W.s2 * s2 + REAL_W.s4 * s4 + REAL_W.s5 * s5 + REAL_W.s6 * s6)) / REAL_W_SUM;
  if (unjustified > 0 && z1 < LOW_ER_Z) score = Math.min(score, CAP_UNJUSTIFIED_LOW_ER);
  score = Math.round(clip(score, 0, 100));

  const hiddenShare = inp.posts.length ? (inp.posts.length - visible.length) / inp.posts.length : 0;
  const lowConfidence =
    visible.length < LOW_CONF_N || shortSeries || F < LOW_CONF_FOLLOWERS || hiddenShare > LOW_CONF_HIDDEN_SHARE;
  return { score, parts: { s1, s2, s4, s5, s6 }, z1, unjustifiedJumps: unjustified, lowConfidence, band: realBand(score) };
}

export type PostRealnessCtx = {
  post?: ScorePost; // a2/a3 için ham sayılar; yoksa ikisi 1
  medCommentRatio?: number; // hesabın medyan yorum/beğeni oranı
  qBar?: number;
  accountLowConfidence?: boolean;
};
export type PostRealnessFlag = "early" | "low_conf" | "suspicious" | "hidden";
export type PostRealness = { score: number; flags: PostRealnessFlag[]; lowConfidence: boolean; band: RealBand };

export function postRealness(ps: PostScore, accountScore: number, ctx: PostRealnessCtx = {}): PostRealness {
  const a1 =
    ps.z >= A1_Z_FULL_PENALTY && ps.quality === 0 ? A1_PENALTY_VALUE : 1 - clip((Math.abs(ps.z) - 1) / 3, 0, 1);

  let a2 = 1;
  const p = ctx.post;
  if (p && p.format === "reels" && p.likes != null && p.views != null) {
    const qBar = ctx.qBar ?? Q_BAR;
    const q = (p.likes + QUALITY_SMOOTH * qBar) / (p.views + QUALITY_SMOOTH);
    const zq = Math.log(q / qBar) / Q_Z_SCALE;
    a2 = 1 - clip(-zq / 3, 0, 1) * ((ps.reach ?? 0) > 1 ? 1 : 0.5);
  }

  let a3 = 1;
  if (p && p.likes != null && p.likes > 0 && ctx.medCommentRatio && ctx.medCommentRatio > 0) {
    const rp = Math.max(p.comments, 0.5) / p.likes; // yorum 0 ise log tanımsız olmasın
    a3 = 1 - clip((Math.abs(Math.log(rp / ctx.medCommentRatio)) / A3_SCALE - 1) / 3, 0, 1);
  }

  const score = Math.round(clip(100 * (POST_W.a1 * a1 + POST_W.a2 * a2 + POST_W.a3 * a3 + POST_W.acc * (accountScore / 100)), 0, 100));
  const early = ps.decision === "early";
  const lowConfidence = ps.lowConfidence || early || !!ctx.accountLowConfidence;
  const flags: PostRealnessFlag[] = [];
  if (early) flags.push("early");
  if (lowConfidence) flags.push("low_conf");
  if (score < POST_SUSPICIOUS) flags.push("suspicious");
  if (score < POST_HIDDEN) flags.push("hidden");
  return { score, flags, lowConfidence, band: realBand(score) };
}

// sıra_son = sıra·(0,5 + 0,5·G_p/100)
export function finalRank(rank: number, postScore: number): number {
  return rank * (FINAL_RANK_FLOOR + (1 - FINAL_RANK_FLOOR) * (postScore / 100));
}

// Hesabın medyan yorum/beğeni oranı (a3 girdisi).
export function medianCommentRatio(posts: ScorePost[]): number {
  return median(posts.filter((p) => (p.likes ?? 0) > 0).map((p) => p.comments / (p.likes as number)));
}
