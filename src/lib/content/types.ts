export type MediaType = "REELS" | "VIDEO" | "IMAGE" | "CAROUSEL";

export type OwnProfile = {
  username: string;
  followersCount: number | null;
};

// Eksik metrik null (0 değil). engagement/outlier_ratio burada yok: skorlama serviste.
export type OwnPost = {
  externalId: string;
  permalink: string | null;
  caption: string;
  mediaType: MediaType | null;
  postedAt: string; // ISO
  thumbnailUrl: string | null;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saves: number | null;
  shares: number | null;
  avgWatchMs: number | null;
};

// Hesap düzeyi günlük satır (metrics_daily).
export type DailyMetrics = {
  date: string; // YYYY-MM-DD
  reach: number | null;
  views: number | null;
  accountsEngaged: number | null;
  totalInteractions: number | null;
  followsAndUnfollows: number | null;
  followerCount: number | null;
  profileLinksTaps: number | null;
};

export type OwnFetchResult = { profile: OwnProfile; posts: OwnPost[]; daily: DailyMetrics[] };

export type OwnConnection = {
  externalAccountId: string | null;
  externalProfileId?: string | null;
  username?: string | null;
  sinceDays?: number; // geriye dönük doldurma (varsayılan 30, en çok 90)
};

// not_configured: anahtar/kaynak yok · addon_required: analitik eklentisi (402/403) · unauthorized: anahtar/bağlantı geçersiz (401)
export type ContentErrorCode =
  | "not_configured"
  | "addon_required"
  | "unauthorized"
  | "rate_limited"
  | "timeout"
  | "failed";

export class ContentFetchError extends Error {
  constructor(
    public code: ContentErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface ContentFetcher {
  fetchOwn(connection: OwnConnection): Promise<OwnFetchResult>;
}
