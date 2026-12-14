import { CompetitorFetchError, type CompetitorFetcher, type CompetitorPost, type FetchResult } from "./types";

// Sahte veri: kullanıcı adından tohumlanır, her çağrıda aynı sonucu verir (zaman damgaları sabit bir çapadan).
const ANCHOR = Date.parse("2026-11-01T12:00:00Z");
const DAY = 86_400_000;
// "kisisel_" / "personal_" ile başlayan adlar herkese açık işletme hesabı değil sayılır (hata yolu testi için).
const NOT_BUSINESS = /^(kisisel|personal)[._]/;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const fixtureFetcher: CompetitorFetcher = {
  async fetchCompetitor(username: string): Promise<FetchResult> {
    if (NOT_BUSINESS.test(username)) {
      throw new CompetitorFetchError("not_business", "Not a public business or creator account");
    }
    const rnd = mulberry32(hash(username));
    const base = 80 + Math.floor(rnd() * 400);
    const types = ["IMAGE", "VIDEO", "CAROUSEL_ALBUM"] as const;
    // 12 gönderiden ikisi (tohuma göre) 3-5 kat öne çıkar.
    const spikeA = Math.floor(rnd() * 12);
    const spikeB = (spikeA + 3 + Math.floor(rnd() * 6)) % 12;

    const posts: CompetitorPost[] = Array.from({ length: 12 }, (_, i) => {
      const mult = i === spikeA || i === spikeB ? 3 + rnd() * 2 : 0.6 + rnd() * 0.8;
      const likes = Math.round(base * mult);
      const mediaType = types[Math.floor(rnd() * 3)];
      const code = hash(`${username}:${i}`).toString(36);
      return {
        externalId: `${username}_${i}`,
        permalink: `https://www.instagram.com/p/${code}/`,
        caption: `${username} gönderi ${i + 1}`,
        mediaType,
        postedAt: new Date(ANCHOR - i * 3 * DAY).toISOString(),
        likeCount: likes,
        commentsCount: Math.round(likes * (0.03 + rnd() * 0.05)),
        viewCount: mediaType === "VIDEO" ? Math.round(likes * (8 + rnd() * 10)) : null,
      };
    });

    return {
      profile: {
        username,
        displayName: username.replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        followersCount: 1000 + Math.floor(rnd() * 90_000),
        mediaCount: 40 + Math.floor(rnd() * 400),
      },
      posts,
    };
  },
};
