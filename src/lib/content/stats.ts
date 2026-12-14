import { KAT_MIN } from "@/lib/scoring";
import type { DailyMetrics, MediaType } from "./types";

const DAY = 86_400_000;
export const SUMMARY_DAYS = 30;
export const TOP_POSTS = 5;
export const MIN_FOLLOWERS_FOR_RATE = 100; // altında Instagram takipçi metriklerini döndürmez

// Panel/kutu bu satırları DB'den (content_items) okur; tek biçim.
export type ContentRow = {
  externalId: string;
  permalink: string | null;
  mediaType: MediaType | null;
  postedAt: string | null;
  thumbnailUrl: string | null;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saves: number | null;
  shares: number | null;
  outlierRatio: number | null;
};

export type Summary30d = {
  views: number;
  reach: number;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  reelsCount: number;
  highlights: number; // kat ≥ eşik olan gönderi sayısı (son 30 gün)
  followerDelta: number | null; // yok ⇒ null
};

const since = (now: Date) => now.getTime() - SUMMARY_DAYS * DAY;
const sum = (xs: (number | null | undefined)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);
const hasAny = (xs: (number | null | undefined)[]) => xs.some((x) => x != null);
const inWindowDaily = (daily: DailyMetrics[], now: Date) =>
  daily.filter((d) => Date.parse(d.date) > since(now) && Date.parse(d.date) <= now.getTime());

// İzlenme/erişim hesap günlüğünden (yoksa gönderi toplamı); beğeni, yorum, kaydetme, paylaşım son 30 günde yayımlanan gönderilerden.
export function summary30d(rows: ContentRow[], daily: DailyMetrics[], now: Date = new Date()): Summary30d {
  const posts = rows.filter((r) => r.postedAt && Date.parse(r.postedAt) > since(now) && Date.parse(r.postedAt) <= now.getTime());
  const d = inWindowDaily(daily, now);
  return {
    views: hasAny(d.map((x) => x.views)) ? sum(d.map((x) => x.views)) : sum(posts.map((p) => p.views)),
    reach: hasAny(d.map((x) => x.reach)) ? sum(d.map((x) => x.reach)) : sum(posts.map((p) => p.reach)),
    likes: sum(posts.map((p) => p.likes)),
    comments: sum(posts.map((p) => p.comments)),
    saves: sum(posts.map((p) => p.saves)),
    shares: sum(posts.map((p) => p.shares)),
    reelsCount: posts.filter((p) => p.mediaType === "REELS").length,
    highlights: posts.filter((p) => p.outlierRatio != null && p.outlierRatio >= KAT_MIN).length,
    followerDelta: hasAny(d.map((x) => x.followsAndUnfollows)) ? sum(d.map((x) => x.followsAndUnfollows)) : null,
  };
}

// En yüksek kat (outlier_ratio) ilk N; kat'ı olmayan girmez. Eşitlikte yeni olan önde.
export function topPosts(rows: ContentRow[], limit = TOP_POSTS): ContentRow[] {
  return rows
    .filter((r) => r.outlierRatio != null)
    .sort((a, b) => b.outlierRatio! - a.outlierRatio! || (b.postedAt ?? "").localeCompare(a.postedAt ?? ""))
    .slice(0, limit);
}

// İçerik → Takipçi oku: 30 gün net takipçi artışı / 30 gün erişim toplamı (yaklaşık). Veri yoksa null.
export function followerRate(daily: DailyMetrics[], followers: number | null, now: Date = new Date()): number | null {
  if (followers == null || followers < MIN_FOLLOWERS_FOR_RATE) return null;
  const d = inWindowDaily(daily, now);
  if (!hasAny(d.map((x) => x.followsAndUnfollows))) return null;
  const reach = sum(d.map((x) => x.reach));
  return reach > 0 ? sum(d.map((x) => x.followsAndUnfollows)) / reach : null;
}
