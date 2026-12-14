import { APIFY_RUN_TIMEOUT_S, postActor } from "./apify";
import { CompetitorFetchError, type FetchHooks } from "./types";

// Reels izlenmesi: profil aktörü (instagram-profile-scraper) latestPosts'ta izlenme VERMEZ; reel aktörü videoPlayCount verir
// (canlı ölçüm, 7 Ara). Sabitlenmiş Reels yanıtın başında ve karışık sırada gelir; "son K" hesabından ayrılır.
const ENDPOINT = "https://api.apify.com/v2/acts/apify~instagram-reel-scraper/run-sync-get-dataset-items";

export const REEL_PINNED_MAX = 3; // Instagram en çok 3 gönderi sabitler
export const REEL_K_FIRST = 12; // varsayılan (Ruling ile değişebilir): rakip ilk eklendiğinde son 12 Reels
export const REEL_K_REFRESH = 4; // varsayılan (Ruling ile değişebilir): sonraki yenilemelerde son 4 Reels

// Gerçek son K Reels için sabitlerin payı eklenir (N = K + 3).
export const reelRequestSize = (k: number) => k + REEL_PINNED_MAX;

// Reel aktörü veri kümesi öğesi (yalnız kullandığımız alanlar; videoViewCount/playCount canlıda null geldi).
export type ApifyReel = {
  shortCode?: string;
  isPinned?: boolean;
  timestamp?: string;
  videoPlayCount?: number | null;
  videoViewCount?: number | null;
  playCount?: number | null;
};

export type ReelView = { shortCode: string; views: number; at: number };

export interface ReelSource {
  fetchReels(username: string, limit: number, hooks?: FetchHooks): Promise<unknown[]>;
}

const viewsOf = (r: ApifyReel): number | null => {
  const v = r.videoPlayCount ?? r.videoViewCount ?? r.playCount;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
};

// Saf: ham öğeler -> {son K (sabit değil, en yeni önce), sabitler}. Kodu, zamanı ya da izlenmesi olmayan öğe atlanır.
export function pickReels(items: unknown[], k: number): { latest: ReelView[]; pinned: ReelView[] } {
  const latest: ReelView[] = [];
  const pinned: ReelView[] = [];
  for (const raw of items) {
    const r = raw as ApifyReel | null;
    if (!r || typeof r !== "object" || !r.shortCode) continue;
    const at = Date.parse(r.timestamp ?? "");
    const views = viewsOf(r);
    if (!Number.isFinite(at) || views == null) continue;
    (r.isPinned === true ? pinned : latest).push({ shortCode: r.shortCode, views, at });
  }
  latest.sort((a, b) => b.at - a.at);
  return { latest: latest.slice(0, k), pinned };
}

// Instagram bağlantısından kısa kod: /p/<kod>/, /reel/<kod>/, /reels/<kod>/, /tv/<kod>/.
export function shortCodeOf(permalink: string): string | null {
  const m = permalink.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

export const apifyReels: ReelSource = {
  async fetchReels(username: string, limit: number, hooks?: FetchHooks): Promise<unknown[]> {
    const t = process.env.APIFY_TOKEN;
    if (!t) throw new CompetitorFetchError("failed", "Apify token is not configured", true);
    const items = await postActor(`${ENDPOINT}?timeout=${APIFY_RUN_TIMEOUT_S}`, { username: [username], resultsLimit: limit }, t, hooks?.beforeRetry);
    return Array.isArray(items) ? items : [];
  },
};
