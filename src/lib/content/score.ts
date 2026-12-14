import { scorePosts, type PostFormat, type ScorePost } from "@/lib/scoring";
import type { OwnPost } from "./types";

export type ScoredOwnPost = { externalId: string; engagement: number; outlierRatio: number | null; isOutlier: boolean };

const FORMAT: Record<string, PostFormat> = { REELS: "reels", VIDEO: "reels", IMAGE: "image", CAROUSEL: "carousel" };

// Kendi gönderilerini rakip kutusuyla AYNI terazide skorlar (13 SPEC "Skor tek yer"): src/lib/scoring.
// Eksik beğeni (null) skor motorunda gizli beğeni gibi tabandan çıkar. saves/shares iletilir, V1 formülü kullanmaz.
export function scoreOwnPosts(posts: OwnPost[], followers: number | null, now: Date = new Date()): ScoredOwnPost[] {
  const input: ScorePost[] = posts.map((p) => ({
    id: p.externalId,
    format: FORMAT[p.mediaType ?? ""] ?? "image",
    postedAt: p.postedAt,
    likes: p.likes,
    comments: p.comments ?? 0,
    views: p.views,
    saves: p.saves,
    shares: p.shares,
  }));
  return scorePosts(input, { followers: followers ?? 0, now }).map((s) => ({
    externalId: s.id,
    engagement: s.m,
    outlierRatio: s.kat,
    isOutlier: s.decision === "outlier",
  }));
}
