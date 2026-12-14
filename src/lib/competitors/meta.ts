import { CompetitorFetchError, type CompetitorFetcher, type CompetitorPost, type FetchResult } from "./types";

// Instagram Graph API, Business Discovery. IG_USER_ID: bizim profesyonel hesabın kimliği.
// Alan listesi R4'te gerçek jetonla doğrulanır (view_count Business Discovery'de yok olabilir, bilerek istenmiyor).
const GRAPH = "https://graph.facebook.com/v21.0";
const MEDIA_FIELDS = "id,caption,media_type,permalink,timestamp,like_count,comments_count";

type Media = {
  id: string;
  caption?: string;
  media_type: CompetitorPost["mediaType"];
  permalink: string;
  timestamp: string;
  like_count?: number;
  comments_count?: number;
  view_count?: number;
};

export const metaFetcher: CompetitorFetcher = {
  async fetchCompetitor(username: string): Promise<FetchResult> {
    const userId = process.env.IG_USER_ID;
    const token = process.env.IG_ACCESS_TOKEN;
    if (!userId || !token) throw new CompetitorFetchError("failed", "Instagram credentials are not configured");

    const fields = `business_discovery.username(${username}){username,name,followers_count,media_count,media.limit(12){${MEDIA_FIELDS}}}`;
    const url = `${GRAPH}/${encodeURIComponent(userId)}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url, { cache: "no-store" });
    const body = await res.json().catch(() => ({}));

    if (!res.ok) {
      const code = body?.error?.code;
      if (code === 4 || code === 17 || code === 32 || code === 613) {
        throw new CompetitorFetchError("rate_limited", "Instagram rate limit reached");
      }
      // 110 / 100: hesap bulunamadı ya da işletme/üretici hesabı değil.
      if (code === 110 || code === 100) {
        throw new CompetitorFetchError("not_business", "Not a public business or creator account");
      }
      throw new CompetitorFetchError("failed", `Instagram request failed (${res.status})`);
    }

    const bd = body.business_discovery;
    if (!bd) throw new CompetitorFetchError("not_business", "Not a public business or creator account");
    const media: Media[] = bd.media?.data ?? [];
    return {
      profile: {
        username: bd.username ?? username,
        displayName: bd.name ?? null,
        followersCount: bd.followers_count ?? 0,
        mediaCount: bd.media_count ?? 0,
      },
      posts: media.map((m) => ({
        externalId: m.id,
        permalink: m.permalink,
        caption: (m.caption ?? "").slice(0, 200),
        mediaType: m.media_type,
        postedAt: m.timestamp,
        likeCount: m.like_count ?? 0,
        commentsCount: m.comments_count ?? 0,
        viewCount: m.view_count ?? null,
      })),
    };
  },
};
