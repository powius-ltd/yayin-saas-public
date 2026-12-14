import { isTurkish } from "../scoring/text";
import { CompetitorFetchError, type AccountSnapshot, type CompetitorPost, type FetchResult, type V2Format, type V2Post } from "./types";

// Apify `apify/instagram-profile-scraper` veri kümesi öğesi (alan adları aktörün README'sinden; canlı doğrulanmadı).
export type ApifyPost = {
  id?: string;
  shortCode?: string;
  type?: "Video" | "Image" | "Sidecar" | string;
  productType?: string;
  url?: string;
  caption?: string | null;
  hashtags?: string[];
  timestamp?: string;
  likesCount?: number | null;
  commentsCount?: number | null;
  videoViewCount?: number | null;
  videoPlayCount?: number | null;
  videoDuration?: number | null;
};

// videoPlayCount: profil aktörünün latestPosts'unda YOK (canlı, CANLI-DENEME-1); reel aktöründe var (canlı ölçüm 7 Ara) →
// izlenme reels.ts + enrich.ts ile shortCode eşlemesiyle yazılır. DOĞRULANMAMIŞ: relatedProfiles (öğe biçimi), productType, followsCount.
export type ApifyItem = {
  username?: string;
  fullName?: string | null;
  biography?: string | null;
  externalUrl?: string | null;
  followersCount?: number | null;
  followsCount?: number | null;
  postsCount?: number | null;
  verified?: boolean;
  private?: boolean;
  isBusinessAccount?: boolean;
  businessCategoryName?: string | null;
  relatedProfiles?: { username?: string; is_private?: boolean }[];
  latestPosts?: ApifyPost[];
  error?: string;
};

const MEDIA: Record<string, CompetitorPost["mediaType"]> = { Video: "VIDEO", Image: "IMAGE", Sidecar: "CAROUSEL_ALBUM" };
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

// Reels izlenmesi: videoPlayCount varsa o, yoksa videoViewCount; video olmayan gönderide null. Canlı profil aktöründe ikisi de
// gelmez (null); gerçek değer Reels zenginleştirmesinden (enrich.ts).
export function viewCountOf(p: ApifyPost): number | null {
  if (p.type !== "Video") return null;
  const v = p.videoPlayCount ?? p.videoViewCount;
  return typeof v === "number" && v >= 0 ? Math.round(v) : null;
}

// Tek eşleme noktası: Apify veri kümesi (dizi) -> bizim {profile, posts}.
// Boş dizi, hata öğesi ya da gizli hesap -> not_public. Kişisel hesap (isBusinessAccount=false) hata değildir.
export function mapApifyResult(items: unknown, requested: string): FetchResult {
  const item = Array.isArray(items) ? (items[0] as ApifyItem | undefined) : undefined;
  if (!item || typeof item !== "object" || item.error || item.private === true) {
    throw new CompetitorFetchError("not_public", "Account not found or private");
  }

  const posts: CompetitorPost[] = [];
  for (const p of item.latestPosts ?? []) {
    if (!p.id || !p.timestamp || !p.url) continue;
    posts.push({
      externalId: String(p.id),
      permalink: p.url,
      caption: (p.caption ?? "").slice(0, 200),
      mediaType: MEDIA[p.type ?? ""] ?? "IMAGE",
      postedAt: new Date(p.timestamp).toISOString(),
      likeCount: num(p.likesCount), // gizli beğeni -1 gelir; 0 sayılır
      commentsCount: num(p.commentsCount),
      viewCount: viewCountOf(p),
    });
  }

  return {
    profile: {
      username: item.username ?? requested,
      displayName: item.fullName || null,
      followersCount: num(item.followersCount),
      mediaCount: num(item.postsCount),
    },
    posts,
  };
}

// ---- v2 eşleme (YAY-13 V6): toplu profil, gizli beğeni bayrağı, biçim, related ----
const FORMAT: Record<string, V2Format> = { Video: "reels", Sidecar: "carousel", Image: "image" };
const HASHTAG = /#([\p{L}\p{N}_]+)/gu;
const USERNAME = /^[a-z0-9._]{1,30}$/;

function hashtagsOf(p: ApifyPost): string[] {
  const raw = p.hashtags?.length ? p.hashtags : [...(p.caption ?? "").matchAll(HASHTAG)].map((m) => m[1]);
  return raw.map((h) => h.toLowerCase());
}

export function mapApifyPostV2(p: ApifyPost): V2Post | null {
  if (!p.id || !p.timestamp || !p.url) return null;
  const hidden = typeof p.likesCount !== "number" || p.likesCount < 0; // -1/null = gizli
  const format = FORMAT[p.type ?? ""] ?? "image";
  return {
    externalId: String(p.id),
    permalink: p.url,
    caption: (p.caption ?? "").slice(0, 200),
    hashtags: hashtagsOf(p),
    format,
    postedAt: new Date(p.timestamp).toISOString(),
    likes: hidden ? null : Math.round(p.likesCount as number),
    likesHidden: hidden,
    comments: num(p.commentsCount),
    views: format === "reels" ? viewCountOf(p) : null,
  };
}

export function mapApifyAccount(item: ApifyItem, requested: string): AccountSnapshot {
  const posts = (item.private === true ? [] : item.latestPosts ?? []).map(mapApifyPostV2).filter((p): p is V2Post => p !== null);
  const freq = new Map<string, number>();
  for (const p of posts) for (const h of p.hashtags) freq.set(h, (freq.get(h) ?? 0) + 1);
  const topHashtags = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([h]) => h);
  const related = (item.relatedProfiles ?? [])
    .map((r) => r.username?.toLowerCase() ?? "")
    .filter((u) => USERNAME.test(u))
    .slice(0, 20);
  const bio = (item.biography ?? "").slice(0, 300);
  const tr = isTurkish([bio, ...posts.slice(0, 5).map((p) => p.caption)].join(" "));
  const times = posts.map((p) => new Date(p.postedAt).getTime());
  return {
    username: (item.username ?? requested).toLowerCase(),
    followers: num(item.followersCount),
    follows: typeof item.followsCount === "number" ? num(item.followsCount) : null,
    postsCount: typeof item.postsCount === "number" ? num(item.postsCount) : null,
    bio,
    externalUrl: item.externalUrl || null,
    isPrivate: item.private === true,
    related,
    topHashtags,
    language: tr == null ? null : tr ? "tr" : "en",
    lastPostAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    posts,
  };
}

// Toplu veri kümesi -> {accounts, missing}. Hata öğesi ya da yanıtta olmayan ad missing; gizli hesap isPrivate ile kalır.
export function mapApifyBatch(items: unknown, requested: string[]): { accounts: Record<string, AccountSnapshot>; missing: string[] } {
  const accounts: Record<string, AccountSnapshot> = {};
  if (Array.isArray(items)) {
    for (const raw of items) {
      const item = raw as ApifyItem | null;
      if (!item || typeof item !== "object" || item.error || !item.username) continue;
      const snap = mapApifyAccount(item, item.username);
      accounts[snap.username] = snap;
    }
  }
  return { accounts, missing: requested.filter((u) => !accounts[u]) };
}
