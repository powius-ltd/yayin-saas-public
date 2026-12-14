export type Frequency = "daily" | "weekly" | "monthly";

export type CompetitorProfile = {
  username: string;
  displayName: string | null;
  followersCount: number;
  mediaCount: number;
};

export type CompetitorPost = {
  externalId: string;
  permalink: string;
  caption: string;
  mediaType: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";
  postedAt: string; // ISO
  likeCount: number;
  commentsCount: number;
  viewCount: number | null; // yalnız Reels/video
};

export type FetchResult = { profile: CompetitorProfile; posts: CompetitorPost[] };

// not_business: Meta/fixture (işletme değil); not_public: hesap bulunamadı ya da gizli (Apify); busy: aynı rakip şu an çekiliyor; budget: aylık veri tavanı (çağrı yapılmadı).
export type FetchErrorCode = "not_business" | "not_public" | "rate_limited" | "timeout" | "busy" | "failed" | "budget";

export class CompetitorFetchError extends Error {
  constructor(
    public code: FetchErrorCode,
    message: string,
    // true: istek sağlayıcıya HİÇ çıkmadı (ör. token yok); yalnız bu durumda bütçe ayırması iade edilir.
    public notSent = false,
  ) {
    super(message);
  }
}

export interface CompetitorFetcher {
  fetchCompetitor(username: string): Promise<FetchResult>;
}

// ---- v2: ortak önbellek için toplu profil kaynağı (YAY-13 V6) ----
export type V2Format = "reels" | "carousel" | "image";

export type V2Post = {
  externalId: string;
  permalink: string;
  caption: string; // ≤200
  hashtags: string[];
  format: V2Format;
  postedAt: string; // ISO
  likes: number | null; // null = gizli beğeni
  likesHidden: boolean;
  comments: number;
  views: number | null; // yalnız reels
};

export type AccountSnapshot = {
  username: string;
  followers: number;
  follows: number | null;
  postsCount: number | null;
  bio: string; // ≤300
  externalUrl: string | null;
  isPrivate: boolean;
  related: string[]; // ≤20
  topHashtags: string[]; // ≤10, sıklığa göre
  language: "tr" | "en" | null; // bio + açıklamalardan sezgi (tr değilse en)
  lastPostAt: string | null;
  posts: V2Post[];
};

// Toplu sonuç: bulunamayan/hatalı öğe missing'e düşer; tek hesap tüm çağrıyı düşürmez.
export type ProfileBatch = { accounts: Record<string, AccountSnapshot>; missing: string[] };

// beforeRetry: ücretli yeniden denemeden önce çağrılır; false dönerse ikinci çağrı yapılmaz (kendi bütçe ayırmasını alır).
export type FetchHooks = { beforeRetry?: () => Promise<boolean> };

export interface ProfileSource {
  fetchProfiles(usernames: string[], hooks?: FetchHooks): Promise<ProfileBatch>;
}

// Hashtag/arama: yalnız kullanıcı adı listesi (profil verisi fetchProfiles ile gelir).
export interface DiscoverySource {
  searchUsers(term: string, hooks?: FetchHooks): Promise<string[]>;
  hashtagAuthors(tag: string, hooks?: FetchHooks): Promise<string[]>;
}
