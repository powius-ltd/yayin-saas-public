import atolyenova from "./fixtures/apify/atolyenova.json";
import gizli from "./fixtures/apify/gizli.hesap.json";
import kisisel from "./fixtures/apify/kisisel.deniz.json";
import mutfak from "./fixtures/apify/mutfakdefteri.json";
import beslenmeOkulu from "./fixtures/apify/beslenme.okulu.json";
import demoKoc from "./fixtures/apify/demo.koc.json";
import fitkocElif from "./fixtures/apify/fitkoc.elif.json";
import hashtagBeslenme from "./fixtures/apify/hashtag/beslenme.json";
import hashtagKocluk from "./fixtures/apify/hashtag/kocluk.json";
import hashtagSaglikli from "./fixtures/apify/hashtag/saglikliyasam.json";
import overrides from "./fixtures/apify/overrides.json";
import searchBeslenme from "./fixtures/apify/search/beslenme.json";
import searchKocluk from "./fixtures/apify/search/kocluk.json";
import searchSaglikli from "./fixtures/apify/search/saglikli.json";
import sisik from "./fixtures/apify/sisik.hesap.json";
import wellness from "./fixtures/apify/wellness.studio.tr.json";
import { mapApifyBatch, mapApifyResult, type ApifyItem } from "./apify-map";
import { foldTr } from "../scoring/text";
import type { CompetitorFetcher, DiscoverySource, FetchResult, ProfileBatch, ProfileSource } from "./types";

// Ağ yok: kayıtlı Apify çıktılarıyla aynı eşleme fonksiyonunu çalıştırır (COMPETITOR_SOURCE=apify-fixture).
const KNOWN: Record<string, unknown> = {
  atolyenova: [atolyenova],
  mutfakdefteri: [mutfak],
  "kisisel.deniz": [kisisel],
  "gizli.hesap": gizli,
  "demo.koc": [demoKoc],
  "sisik.hesap": [sisik],
  "fitkoc.elif": [fitkocElif],
  "wellness.studio.tr": [wellness],
  "beslenme.okulu": [beslenmeOkulu],
};
// Tanınmayan ad için addan türetilen şablonun üstüne yazılan alanlar (fixtures/apify/overrides.json).
type Override = { followersCount?: number; followsCount?: number; postsCount?: number; biography?: string; externalUrl?: string; hashtags?: string[] };
const OVERRIDES = overrides as Record<string, Override>;
// "yok_" / "gizli_" ile başlayan adlar bulunamayan/gizli hesap sayılır.
const MISSING = /^(yok|gizli)[._]/;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Tanınmayan ad: atolyenova şablonu, kimlikleri ve sayıları addan türetilerek (deterministik).
function derived(username: string): unknown {
  const seed = hash(username);
  const ov = OVERRIDES[username];
  const factor = ov?.followersCount ? ov.followersCount / atolyenova.followersCount : 0.3 + (seed % 100) / 40;
  const item = structuredClone(atolyenova) as ApifyItem;
  item.username = username;
  item.fullName = username.replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  item.followersCount = ov?.followersCount ?? Math.round((item.followersCount ?? 0) * factor);
  if (ov) Object.assign(item, { followsCount: ov.followsCount ?? item.followsCount, postsCount: ov.postsCount ?? item.postsCount, biography: ov.biography ?? item.biography, externalUrl: ov.externalUrl ?? item.externalUrl });
  item.latestPosts = (item.latestPosts ?? []).map((p, i) => {
    const code = `${hash(`${username}:${i}`).toString(36)}${i}`;
    return {
      ...p,
      id: `${seed}${i}`,
      shortCode: code,
      url: `https://www.instagram.com/p/${code}/`,
      caption: `${username} gönderi ${i + 1}`,
      ...(ov?.hashtags ? { hashtags: [ov.hashtags[i % ov.hashtags.length], ov.hashtags[(i + 1) % ov.hashtags.length]] } : {}),
      likesCount: p.likesCount && p.likesCount > 0 ? Math.round(p.likesCount * factor) : p.likesCount,
    };
  });
  return [item];
}

// Ham profil aktörü öğeleri (fixture): Reels fixture kaynağı aynı gönderilerden beslenir.
export function fixtureProfileItems(username: string): unknown[] {
  return (KNOWN[username] ?? (MISSING.test(username) ? [] : derived(username))) as unknown[];
}

export const apifyFixtureFetcher: CompetitorFetcher = {
  async fetchCompetitor(username: string): Promise<FetchResult> {
    // Yalnız denemeler için: "çekiliyor…" durumunu görmek ve eşzamanlılığı sınamak.
    const delay = Number(process.env.COMPETITOR_FIXTURE_DELAY_MS ?? 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    const items = KNOWN[username] ?? (MISSING.test(username) ? [] : derived(username));
    return mapApifyResult(items, username);
  },
};

// ---- v2: toplu profil + keşif (ağ yok) ----
const DAY = 86_400_000;
const ANCHOR = Date.UTC(2026, 10, 23); // fixture'ların "bugün"ü; gönderi tarihleri gün olarak bugüne kaydırılır

function shiftDays(now: number): number {
  return Math.max(0, Math.floor((now - ANCHOR) / DAY));
}

export const apifyFixtureProfiles: ProfileSource = {
  async fetchProfiles(usernames: string[]): Promise<ProfileBatch> {
    const delay = Number(process.env.COMPETITOR_FIXTURE_DELAY_MS ?? 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    const items = usernames.flatMap(fixtureProfileItems);
    const batch = mapApifyBatch(items, usernames);
    const shift = shiftDays(Date.now()) * DAY;
    for (const a of Object.values(batch.accounts)) {
      for (const p of a.posts) p.postedAt = new Date(new Date(p.postedAt).getTime() + shift).toISOString();
      if (a.lastPostAt) a.lastPostAt = new Date(new Date(a.lastPostAt).getTime() + shift).toISOString();
    }
    return batch;
  },
};

const SEARCH: Record<string, unknown[]> = { kocluk: searchKocluk, beslenme: searchBeslenme, saglikli: searchSaglikli };
const HASHTAG: Record<string, unknown[]> = { kocluk: hashtagKocluk, beslenme: hashtagBeslenme, saglikliyasam: hashtagSaglikli };

const names = (items: unknown[], field: string): string[] =>
  items.map((i) => (i as Record<string, string>)[field]).filter(Boolean);

export const apifyFixtureDiscovery: DiscoverySource = {
  async searchUsers(term: string): Promise<string[]> {
    return names(SEARCH[foldTr(term).replace(/[^a-z0-9]/g, "")] ?? [], "username");
  },
  async hashtagAuthors(tag: string): Promise<string[]> {
    return names(HASHTAG[foldTr(tag).replace(/[^a-z0-9]/g, "")] ?? [], "ownerUsername");
  },
};
