import type { CompetitorPost } from "./types";

/**
 * @deprecated YAY-13: skor tek yerde, `src/lib/scoring` (scorePosts + accountRealness). Bu dosya yalnız eski testler için kalır;
 * silinmesi elle test kapısından sonra (YOL "Sonra").
 */
export const OUTLIER_THRESHOLD = 2;
export const BASELINE_POSTS = 12;
const VIEW_WEIGHT = 1 / 100;

// Etkileşim = beğeni + yorum (+ izlenme/100, yalnız izlenme sayısı olan Reels/video için).
export function engagement(p: Pick<CompetitorPost, "likeCount" | "commentsCount" | "viewCount">): number {
  return p.likeCount + p.commentsCount + (p.viewCount != null ? p.viewCount * VIEW_WEIGHT : 0);
}

export type ScoredPost = CompetitorPost & { engagement: number; outlierRatio: number | null; isOutlier: boolean };

// Oran = gönderinin etkileşimi / hesabın en yeni 12 gönderisinin etkileşim ortalaması.
export function scorePosts(posts: CompetitorPost[]): ScoredPost[] {
  const newest = [...posts].sort((a, b) => b.postedAt.localeCompare(a.postedAt)).slice(0, BASELINE_POSTS);
  const avg = newest.length ? newest.reduce((s, p) => s + engagement(p), 0) / newest.length : 0;
  return posts.map((p) => {
    const e = engagement(p);
    const ratio = avg > 0 ? e / avg : null;
    return { ...p, engagement: e, outlierRatio: ratio, isOutlier: ratio != null && ratio >= OUTLIER_THRESHOLD };
  });
}
