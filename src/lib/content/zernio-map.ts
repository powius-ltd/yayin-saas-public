import { ContentFetchError, type DailyMetrics, type MediaType, type OwnFetchResult, type OwnPost } from "./types";

// Zernio yanıtlarından {profile, posts, daily}: TEK eşleme noktası (fixture ve gerçek çekici ikisi de bunu kullanır).
//
// DOĞRULANMADI (docs.zernio.com 16 Kas'ta görülmeyen; fixture'da varsayım, ilk gerçek koşuda karşılaştırılacak):
//  1. `/analytics` `posts[]` liste öğesinin alanları (tek gönderi biçimi varsayıldı).
//  2. `mediaType` değerleri (burada: reel/video/image/carousel, büyük-küçük harf ve "_album" eki toleranslı).
//  3. `follower-stats` yanıtının `accounts[].stats[]` içi (`{date, followers}` varsayıldı) ve `granularity` değerleri.
//  4. Hesap bilgisi (kullanıcı adı, takipçi sayısı): `GET /v1/accounts` yalnız `_id`,`platform` ile görüldü; `account` bloğu varsayım.
//  5. Reels ortalama izlenme süresi Zernio'da yok sayıldı: `avgWatchMs` hep null.
//  6. Hız sınırı, Zernio profile oluşturma uç noktası, `state` doğrulaması (eşlemeyi etkilemez).
// Doğrulanan: bağlan, account-insights (`metrics{ad:{total,values[]}}`, `unavailableMetrics`), `/analytics` üst yapısı.

export type ZernioMetric = { total?: number | null; values?: { date: string; value: number | null }[] };
export type ZernioInsights = {
  metrics?: Record<string, ZernioMetric | undefined>;
  unavailableMetrics?: { metric: string; reason?: string }[];
  dataDelay?: string;
};
export type ZernioPost = {
  postId?: string;
  publishedAt?: string;
  thumbnailUrl?: string | null;
  mediaType?: string | null;
  content?: string | null;
  analytics?: {
    impressions?: number | null;
    reach?: number | null;
    likes?: number | null;
    comments?: number | null;
    shares?: number | null;
    saves?: number | null;
    clicks?: number | null;
    views?: number | null;
  };
  platformAnalytics?: { platform?: string; platformPostId?: string; platformPostUrl?: string }[];
};

// Çekicinin (fixture ya da gerçek) topladığı ham paket.
export type ZernioBundle = {
  account?: { accountId?: string; username?: string; followersCount?: number | null };
  analytics?: { posts?: ZernioPost[]; hasAnalyticsAccess?: boolean };
  reachSeries?: ZernioInsights; // reach, time_series (tek çağrı)
  dailyTotals?: { date: string; metrics?: ZernioInsights["metrics"]; unavailableMetrics?: ZernioInsights["unavailableMetrics"] }[]; // 1 günlük total_value çağrıları
  followerStats?: { accounts?: { accountId?: string; stats?: { date: string; followers: number | null }[] }[] } | null;
  error?: { status: number; code?: string };
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

export function mediaTypeOf(raw: string | null | undefined): MediaType | null {
  const t = (raw ?? "").toLowerCase().replace(/_album$/, "");
  if (t === "reel" || t === "reels") return "REELS";
  if (t === "video") return "VIDEO";
  if (t === "image" || t === "photo") return "IMAGE";
  if (t === "carousel" || t === "sidecar") return "CAROUSEL";
  return null;
}

function mapPost(p: ZernioPost): OwnPost | null {
  if (!p.postId || !p.publishedAt) return null;
  const a = p.analytics ?? {};
  const ig = p.platformAnalytics?.find((x) => x.platform === "instagram") ?? p.platformAnalytics?.[0];
  return {
    externalId: ig?.platformPostId ?? p.postId,
    permalink: ig?.platformPostUrl ?? null,
    caption: (p.content ?? "").slice(0, 200),
    mediaType: mediaTypeOf(p.mediaType),
    postedAt: p.publishedAt,
    thumbnailUrl: p.thumbnailUrl ?? null,
    views: num(a.views), // `impressions` bilerek kullanılmaz (Meta kaldırdı)
    reach: num(a.reach),
    likes: num(a.likes),
    comments: num(a.comments),
    saves: num(a.saves),
    shares: num(a.shares),
    avgWatchMs: null,
  };
}

function mapDaily(b: ZernioBundle): DailyMetrics[] {
  const byDate = new Map<string, DailyMetrics>();
  const row = (date: string): DailyMetrics => {
    let r = byDate.get(date);
    if (!r) {
      r = { date, reach: null, views: null, accountsEngaged: null, totalInteractions: null, followsAndUnfollows: null, followerCount: null, profileLinksTaps: null };
      byDate.set(date, r);
    }
    return r;
  };
  for (const v of b.reachSeries?.metrics?.reach?.values ?? []) row(v.date).reach = num(v.value);
  for (const day of b.dailyTotals ?? []) {
    const m = day.metrics ?? {};
    const r = row(day.date);
    // Metrik yoksa ya da unavailableMetrics'teyse null kalır (0 yazılmaz).
    r.views = num(m.views?.total);
    r.accountsEngaged = num(m.accounts_engaged?.total);
    r.totalInteractions = num(m.total_interactions?.total);
    r.followsAndUnfollows = typeof m.follows_and_unfollows?.total === "number" ? Math.round(m.follows_and_unfollows.total) : null; // eksi olabilir
    r.profileLinksTaps = num(m.profile_links_taps?.total);
    if (r.reach === null) r.reach = num(m.reach?.total);
  }
  for (const s of b.followerStats?.accounts?.[0]?.stats ?? []) row(s.date).followerCount = num(s.followers);
  return [...byDate.values()].sort((x, y) => x.date.localeCompare(y.date));
}

export function mapZernio(bundle: unknown): OwnFetchResult {
  const b = (bundle ?? {}) as ZernioBundle;
  if (b.error) {
    if (b.error.status === 402 || b.error.status === 403 || b.error.code === "analytics_addon_required") {
      throw new ContentFetchError("addon_required", "Analytics add-on is required");
    }
    if (b.error.status === 401) throw new ContentFetchError("unauthorized", "Connection needs to be renewed");
    throw new ContentFetchError("failed", `Zernio request failed (${b.error.status})`);
  }
  if (b.analytics?.hasAnalyticsAccess === false) throw new ContentFetchError("addon_required", "Analytics add-on is required");
  if (!b.analytics || !b.account) throw new ContentFetchError("failed", "Unexpected Zernio response");

  const posts = (b.analytics.posts ?? []).map(mapPost).filter((p): p is OwnPost => p !== null);
  return {
    profile: { username: b.account.username ?? "", followersCount: num(b.account.followersCount) },
    posts,
    daily: mapDaily(b),
  };
}
