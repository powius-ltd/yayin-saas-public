import { postActor } from "./apify";
import { CompetitorFetchError, type DiscoverySource, type FetchHooks } from "./types";

// Hashtag + arama aktörleri (gerçek kod, çağrılmaz; testte yalnız sahte fetch).
// DOĞRULANMAMIŞ (VK görevi): aktör adları ve girdi alanları (search, searchType, searchLimit, hashtags, resultsType, resultsLimit)
// ile çıktı alanları (username, ownerUsername) aktör README'sinden; ilk canlı koşuda fixture ile karşılaştırılır.
const BASE = "https://api.apify.com/v2/acts";
const SEARCH = `${BASE}/apify~instagram-search-scraper/run-sync-get-dataset-items`;
const HASHTAG = `${BASE}/apify~instagram-hashtag-scraper/run-sync-get-dataset-items`;
export const SEARCH_LIMIT = 20; // tahmin
export const HASHTAG_LIMIT = 30; // tahmin: gönderi sayısı (yazarlar tekilleştirilir)
const TIMEOUT_S = 120;
const USERNAME = /^[a-z0-9._]{1,30}$/;

export const searchRequest = (term: string) => ({
  url: `${SEARCH}?timeout=${TIMEOUT_S}`,
  body: { search: term, searchType: "user", searchLimit: SEARCH_LIMIT },
});
export const hashtagRequest = (tag: string) => ({
  url: `${HASHTAG}?timeout=${TIMEOUT_S}`,
  body: { hashtags: [tag.replace(/^#/, "")], resultsType: "posts", resultsLimit: HASHTAG_LIMIT },
});

export function uniqueUsernames(items: unknown, field: "username" | "ownerUsername"): string[] {
  const out = new Set<string>();
  if (Array.isArray(items)) {
    for (const it of items) {
      const u = (it as Record<string, unknown> | null)?.[field];
      if (typeof u === "string" && USERNAME.test(u.toLowerCase())) out.add(u.toLowerCase());
    }
  }
  return [...out];
}

function token(): string {
  const t = process.env.APIFY_TOKEN;
  if (!t) throw new CompetitorFetchError("failed", "Apify token is not configured", true);
  return t;
}

export const apifyDiscovery: DiscoverySource = {
  async searchUsers(term: string, hooks?: FetchHooks): Promise<string[]> {
    const { url, body } = searchRequest(term);
    return uniqueUsernames(await postActor(url, body, token(), hooks?.beforeRetry), "username");
  },
  async hashtagAuthors(tag: string, hooks?: FetchHooks): Promise<string[]> {
    const { url, body } = hashtagRequest(tag);
    return uniqueUsernames(await postActor(url, body, token(), hooks?.beforeRetry), "ownerUsername");
  },
};
