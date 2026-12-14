import { mapApifyBatch, mapApifyResult } from "./apify-map";
import { CompetitorFetchError, type CompetitorFetcher, type FetchHooks, type FetchResult, type ProfileBatch, type ProfileSource } from "./types";

// Gerçek Apify çağrısı (COMPETITOR_SOURCE=apify). Henüz canlıda denenmedi; varsayılan kaynak değil.
const ENDPOINT = "https://api.apify.com/v2/acts/apify~instagram-profile-scraper/run-sync-get-dataset-items";
export const APIFY_RUN_TIMEOUT_S = 120;
const RETRY_STATUS = new Set([408, 429]);

export const apifyRequest = (username: string) => ({
  url: `${ENDPOINT}?timeout=${APIFY_RUN_TIMEOUT_S}`,
  body: { usernames: [username], resultsLimit: 12 },
});

// Ortak çağrı: bir aktöre POST, 125 sn istemci zaman aşımı. Kod dışı hata metni dışarı verilmez.
// 408/429 yeniden denemesi ücretli ikinci koşudur: YALNIZ beforeRetry verilmiş ve ayırma almışsa (true) yapılır; kanca yoksa tekrar yok.
export async function postActor(url: string, body: unknown, token: string, beforeRetry?: () => Promise<boolean>): Promise<unknown> {
  let res = await send(url, body, token);
  if (RETRY_STATUS.has(res.status) && beforeRetry && (await beforeRetry())) res = await send(url, body, token);
  if (res.status === 408) throw new CompetitorFetchError("timeout", "Apify run timed out");
  if (res.status === 429) throw new CompetitorFetchError("rate_limited", "Apify rate limit reached");
  if (!res.ok) throw new CompetitorFetchError("failed", `Apify request failed (${res.status})`);
  return res.json().catch(() => null);
}

async function send(url: string, body: unknown, token: string): Promise<Response> {
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
      // Aktörün kendi süresi 120 sn; ağ payı için 125 sn.
      signal: AbortSignal.timeout((APIFY_RUN_TIMEOUT_S + 5) * 1000),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new CompetitorFetchError("timeout", "Apify request timed out");
    }
    throw new CompetitorFetchError("failed", "Apify request failed");
  }
}

function token(): string {
  const t = process.env.APIFY_TOKEN;
  if (!t) throw new CompetitorFetchError("failed", "Apify token is not configured", true);
  return t;
}

export const apifyFetcher: CompetitorFetcher = {
  async fetchCompetitor(username: string): Promise<FetchResult> {
    const { url, body } = apifyRequest(username);
    return mapApifyResult(await postActor(url, body, token()), username);
  },
};

// Toplu profil (v2 önbellek): tek çağrıda çok kullanıcı adı. Gerçek kod, testte yalnız sahte fetch.
export const apifyProfiles: ProfileSource = {
  async fetchProfiles(usernames: string[], hooks?: FetchHooks): Promise<ProfileBatch> {
    if (usernames.length === 0) return { accounts: {}, missing: [] };
    const t = token();
    const items = await postActor(`${ENDPOINT}?timeout=${APIFY_RUN_TIMEOUT_S}`, { usernames, resultsLimit: 12 }, t, hooks?.beforeRetry);
    return mapApifyBatch(items, usernames);
  },
};
