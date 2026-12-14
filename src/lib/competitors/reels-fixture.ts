import sample from "./fixtures/apify/reels/sample.json";
import { fixtureProfileItems } from "./apify-fixture";
import type { ApifyItem } from "./apify-map";
import type { ReelSource } from "./reels";

// Ağ yok (COMPETITOR_SOURCE ≠ apify): reel aktörü yanıt biçimi canlı örnekten (sample.json, kırpılmış, 7 Ara).
// Gerçekteki gibi önce sabitler (örneğin 3 sabiti, profilde eşleşmez), sonra profil fixture'ının Video gönderileri
// (aynı shortCode, izlenme fixture'daki videoPlayCount/videoViewCount) en yeni önce; toplam `limit` öğe.
const PINNED = sample.filter((r) => r.isPinned);

export const fixtureReels: ReelSource = {
  async fetchReels(username: string, limit: number): Promise<unknown[]> {
    const item = fixtureProfileItems(username)[0] as ApifyItem | undefined;
    if (!item || item.private === true || item.error) return [];
    const reels = (item.latestPosts ?? [])
      .filter((p) => p.type === "Video" && p.shortCode && p.timestamp)
      .sort((a, b) => Date.parse(b.timestamp!) - Date.parse(a.timestamp!))
      .map((p) => ({
        shortCode: p.shortCode, type: "Video", productType: "clips", isPinned: false, timestamp: p.timestamp,
        videoPlayCount: p.videoPlayCount ?? p.videoViewCount ?? null, likesCount: p.likesCount, commentsCount: p.commentsCount, url: p.url,
      }));
    return [...PINNED, ...reels].slice(0, limit);
  },
};
