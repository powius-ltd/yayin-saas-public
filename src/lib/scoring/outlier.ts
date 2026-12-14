import {
  BAND_KAT, BASELINE_MAX_POSTS, COMMENT_CAP_RATIO, COMMENT_WEIGHT, FULL_N, KAPPA, KAT_MIN, MAD_SCALE,
  MAX_AGE_DAYS, MIN_AGE_HOURS, MIN_FORMAT_N, MIN_TOTAL_POSTS, NU, Q_BAR, QUALITY_LN_SPAN, QUALITY_SMOOTH,
  RANK_REACH_CAP, RANK_W, RANK_Z_CAP, REELS_PRIOR_BANDS, REELS_SIGMA0, SIGMA_FLOOR, STATIC_MU0, STATIC_SIGMA0,
  Z_FULL, Z_LOW,
} from "./config";
import { clip, mad, median } from "./stats";
import type { Band, Decision, PostFormat, PostScore, Prior, ScoreOptions, ScorePost } from "./types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function bandOf(kat: number | null): Band {
  if (kat == null || kat < BAND_KAT.blue) return "none";
  if (kat < BAND_KAT.purple) return "blue";
  if (kat < BAND_KAT.red) return "purple";
  return "red";
}

// Etkileşim ölçüsü m: reels = izlenme; diğerleri = beğeni + 3·min(yorum, 0,3·beğeni). saves/shares kullanılmaz.
export function engagementM(p: ScorePost): number {
  if (p.format === "reels") return p.views ?? 0;
  const likes = p.likes ?? 0;
  return likes + COMMENT_WEIGHT * Math.min(p.comments, COMMENT_CAP_RATIO * likes);
}

export function defaultPrior(format: PostFormat, followers: number): Prior {
  if (format === "reels") {
    const band = REELS_PRIOR_BANDS.find((b) => followers < b.maxFollowers) ?? REELS_PRIOR_BANDS[REELS_PRIOR_BANDS.length - 1];
    return { mu0: band.mu0, sigma0: REELS_SIGMA0, qBar: Q_BAR };
  }
  return { mu0: STATIC_MU0, sigma0: STATIC_SIGMA0, qBar: Q_BAR };
}

type Item = { p: ScorePost; t: number; m: number; y: number; hidden: boolean };

// Gönderi başına skor. Girdi sırası korunur. Saf: I/O yok.
export function scorePosts(posts: ScorePost[], opts: ScoreOptions): PostScore[] {
  const now = new Date(opts.now).getTime();
  const F = opts.followers;
  const lnF = Math.log(1 + F);
  const items: Item[] = posts.map((p) => {
    const m = engagementM(p);
    return { p, t: new Date(p.postedAt).getTime(), m, y: Math.log(1 + m) - lnF, hidden: p.likes == null };
  });
  const ageOk = (it: Item) => now - it.t >= MIN_AGE_HOURS * HOUR && now - it.t <= MAX_AGE_DAYS * DAY;
  const eligible = items.filter((it) => !it.hidden && ageOk(it));
  // n_toplam: tabana girebilen tüm gönderiler (p dahil, aynı hesap)
  const nTotal = eligible.length;
  const newestFirst = (a: Item, b: Item) => b.t - a.t;

  return items.map((it): PostScore => {
    const { p } = it;
    const fmt = p.format;
    const isReels = fmt === "reels";
    const prior = { ...defaultPrior(fmt, F), ...opts.prior };
    const reach = isReels ? it.m / Math.max(F, 1) : null;
    const quality = isReels && p.views != null && p.likes != null ? qualityOf(p.likes, p.views, prior.qBar) : null;

    const base = (decision: Decision, extra: Partial<PostScore>): PostScore => ({
      id: p.id, m: it.m, y: it.y, n: 0, z: 0, kat: null, reach, quality, rank: 0,
      decision, lowConfidence: false, band: "none", ...extra,
    });

    if (it.hidden) return base("insufficient", { lowConfidence: true });
    if (nTotal < MIN_TOTAL_POSTS) return base("insufficient", { lowConfidence: true });

    const others = eligible.filter((o) => o !== it).sort(newestFirst);
    const sameFmt = others.filter((o) => o.p.format === fmt).slice(0, BASELINE_MAX_POSTS);
    const pooled = sameFmt.length < MIN_FORMAT_N;
    const baseline = pooled ? others.slice(0, BASELINE_MAX_POSTS) : sameFmt;
    const n = baseline.length;
    const ys = baseline.map((o) => o.y);
    const mu = (n * median(ys) + KAPPA * prior.mu0) / (n + KAPPA);
    const robust = MAD_SCALE * mad(ys);
    const sigma = Math.max(
      Math.sqrt((Math.max(n - 1, 0) * robust * robust + NU * prior.sigma0 ** 2) / (Math.max(n - 1, 0) + NU)),
      SIGMA_FLOOR,
    );
    const z = (it.y - mu) / sigma;
    const medM = median(baseline.map((o) => o.m));
    const kat = baseline.length ? it.m / Math.max(medM, 1) : null;
    // Güven ve eşik biçimin kendi n'ine bağlı (tüm biçimler tabanı kullanılsa bile n<3 düşük güven).
    const lowConfidence = sameFmt.length < FULL_N;
    const early = now - it.t < MIN_AGE_HOURS * HOUR;
    const rank = rankOf(z, reach, quality);

    if (early) return base("early", { n, z, kat, rank, lowConfidence });
    const zMin = lowConfidence ? Z_LOW : Z_FULL;
    const outlier = kat != null && kat >= KAT_MIN && z >= zMin;
    return base(outlier ? "outlier" : "normal", {
      n, z, kat, rank, lowConfidence, band: outlier ? bandOf(kat) : "none",
    });
  });
}

function qualityOf(likes: number, views: number, qBar: number): number {
  const q = (likes + QUALITY_SMOOTH * qBar) / (views + QUALITY_SMOOTH);
  return clip(Math.log(q / qBar) / QUALITY_LN_SPAN, 0, 1);
}

// Reels dışında erişim/kalite yok: o terimler 0 (V2 Gerçeklik çarpanı ayrı).
function rankOf(z: number, reach: number | null, quality: number | null): number {
  const zt = Math.min(z, RANK_Z_CAP) / RANK_Z_CAP;
  const rt = reach == null ? 0 : Math.min(Math.log(1 + reach), RANK_REACH_CAP) / RANK_REACH_CAP;
  return RANK_W.z * zt + RANK_W.reach * rt + RANK_W.quality * (quality ?? 0);
}
