import { followerRate, summary30d, topPosts, type ContentRow, type Summary30d } from "./stats";
import { safeHttpsUrl } from "./url";
import type { DailyMetrics, MediaType } from "./types";

// Sayfa sorgularının ham (snake_case) satırları.
export type ItemRow = {
  external_id: string;
  permalink: string | null;
  media_type: MediaType | null;
  posted_at: string | null;
  thumbnail_url: string | null;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saves: number | null;
  shares: number | null;
  outlier_ratio: number | string | null;
};
export type DailyRow = {
  date: string;
  reach: number | null;
  views: number | null;
  accounts_engaged: number | null;
  total_interactions: number | null;
  follows_and_unfollows: number | null;
  follower_count: number | null;
  profile_links_taps: number | null;
};
export type ConnectionRow = { id: string; username: string | null; status: "active" | "error" | "disconnected"; last_error: string | null; last_run_at: string | null };

// İstemci bileşenine giden serileştirilebilir görünüm. Bağlantılar burada https'e süzülür.
export type ContentView = {
  connection: ConnectionRow;
  summary: Summary30d;
  rate: number | null;
  top: (Omit<ContentRow, "permalink" | "thumbnailUrl"> & { permalink: string | null; thumbnailUrl: string | null })[];
  spark: { views: number[]; followers: number[] }; // kutu mini grafiği: günlük seri, eskiden yeniye (boş olabilir)
};

export function toDaily(r: DailyRow): DailyMetrics {
  return {
    date: r.date, reach: r.reach, views: r.views, accountsEngaged: r.accounts_engaged, totalInteractions: r.total_interactions,
    followsAndUnfollows: r.follows_and_unfollows, followerCount: r.follower_count, profileLinksTaps: r.profile_links_taps,
  };
}

export function toRow(r: ItemRow): ContentRow {
  return {
    externalId: r.external_id, permalink: safeHttpsUrl(r.permalink), mediaType: r.media_type, postedAt: r.posted_at,
    thumbnailUrl: safeHttpsUrl(r.thumbnail_url), views: r.views, reach: r.reach, likes: r.likes, comments: r.comments,
    saves: r.saves, shares: r.shares, outlierRatio: r.outlier_ratio == null ? null : Number(r.outlier_ratio),
  };
}

export function buildContentView(connection: ConnectionRow, items: ItemRow[], dailyRows: DailyRow[], now: Date = new Date()): ContentView {
  const rows = items.map(toRow);
  const daily = dailyRows.map(toDaily);
  const followers = [...daily].sort((a, b) => b.date.localeCompare(a.date)).find((d) => d.followerCount != null)?.followerCount ?? null;
  return {
    connection,
    summary: summary30d(rows, daily, now),
    rate: followerRate(daily, followers, now),
    top: topPosts(rows),
    spark: sparkSeries(daily),
  };
}

// Günlük seriler (tarih sırasıyla); değeri olmayan gün atlanır.
export function sparkSeries(daily: DailyMetrics[]): ContentView["spark"] {
  const d = [...daily].sort((a, b) => a.date.localeCompare(b.date));
  const pick = (f: (x: DailyMetrics) => number | null) => d.map(f).filter((v): v is number => v != null);
  return { views: pick((x) => x.views), followers: pick((x) => x.followerCount) };
}

// Sorgu penceresi başlangıcı (özet 30 gün + 1 gün pay).
export function windowStart(now: Date = new Date()): string {
  return new Date(now.getTime() - 31 * 86_400_000).toISOString();
}
