import type { SupabaseClient } from "@supabase/supabase-js";
import { apifyProfiles } from "./apify";
import { apifyFixtureProfiles } from "./apify-fixture";
import { COST_PROFILE_USD, HARD_CAP_FACTOR, USAGE_CAP_USD, usage } from "@/lib/billing/usage";
import { CompetitorFetchError } from "./types";
import { bandRange, followerBand, poolPrior, type PoolAccount } from "@/lib/scoring/pool";
import type { PostFormat, Prior, ScorePost } from "@/lib/scoring/types";
import type { AccountSnapshot, ProfileBatch, ProfileSource, V2Post } from "./types";

// Ortak önbellek (ig_accounts / ig_posts / ig_follower_series): workspace'siz, yalnız service rolü.
export const CACHE_TTL_DAYS = 5; // tahmin
export const POST_RETENTION_DAYS = 90; // tahmin
export const SERIES_EVERY_DAYS = 7; // tahmin: haftada 1 seri noktası
export const NEGATIVE_TTL_DAYS = 7; // tahmin: bulunamayan/gizli hesap bu kadar gün yeniden çekilmez
const DAY = 86_400_000;

// COMPETITOR_SOURCE=apify → gerçek toplu çağrı; diğerleri fixture (varsayılan; gerçek Apify yalnız açıkça seçilince).
export function getProfileSource(): ProfileSource {
  return process.env.COMPETITOR_SOURCE === "apify" ? apifyProfiles : apifyFixtureProfiles;
}
const isEstimated = () => process.env.COMPETITOR_SOURCE !== "apify";

export type CachedAccounts = { accounts: Record<string, AccountSnapshot>; missing: string[]; fetched: string[]; cached: string[]; costUsd: number; chargedUsd: number };

type AccRow = {
  username: string; followers: number | null; follows: number | null; posts_count: number | null; bio: string | null; external_url: string | null;
  is_private: boolean; related: string[]; top_hashtags: string[]; language: string | null; last_post_at: string | null; last_fetched_at: string | null;
};
type PostRow = {
  username: string; external_id: string; permalink: string | null; format: V2Post["format"] | null; posted_at: string | null; likes: number | null;
  comments: number; views: number | null; caption: string | null; hashtags: string[];
};

const norm = (u: string) => u.trim().toLowerCase();

// Önbellekten oku, bayat/eksik olanları TEK toplu çağrıyla çek, birikimli yaz. Tavan denetimi çağıranın işi
// (izleme tavanda da sürer); her profil (isabet dahil) deftere $ olarak yazılır (sahte modda ve isabette estimated=true).
export async function getAccounts(
  admin: SupabaseClient,
  usernames: string[],
  ws: string,
  opts: { now?: Date; source?: ProfileSource; guard?: boolean; globalDailyCap?: number } = {},
): Promise<CachedAccounts> {
  const now = opts.now ?? new Date();
  const wanted = [...new Set(usernames.map(norm).filter(Boolean))];
  if (wanted.length === 0) return { accounts: {}, missing: [], fetched: [], cached: [], costUsd: 0, chargedUsd: 0 };

  const { data: existing } = await admin.from("ig_accounts").select("username, last_fetched_at, not_found").in("username", wanted);
  const negative = new Set<string>(); // bulunamayan/gizli (negatif önbellek)
  const fresh = new Set(
    ((existing ?? []) as { username: string; last_fetched_at: string | null; not_found: boolean }[])
      .filter((r) => {
        const ttl = (r.not_found ? NEGATIVE_TTL_DAYS : CACHE_TTL_DAYS) * DAY;
        return r.last_fetched_at && now.getTime() - new Date(r.last_fetched_at).getTime() < ttl;
      })
      .map((r) => {
        if (r.not_found) negative.add(r.username);
        return r.username;
      }),
  );
  const stale = wanted.filter((u) => !fresh.has(u));

  const hits = wanted.filter((u) => fresh.has(u));
  const estimated = isEstimated(); // bayrak isabetten bağımsız: üye okuyabildiği için isabet/ıska yan kanal olmasın
  let batch: ProfileBatch = { accounts: {}, missing: [] };
  let costUsd = 0;
  if (stale.length) {
    costUsd = stale.length * COST_PROFILE_USD;
    // Kapılar çağrıdan ÖNCE, hepsi atomik: (1) global günlük sigorta, (2) workspace ayırması — kullanıcı tetikli girişte aylık
    // tavan, izlemede ikinci sert tavan (aylık toplam ≤ 3×cap; oku-sonra-harca yarışı yok). Her ret "budget" koduyla, çağrı yok.
    const cap = opts.guard ? USAGE_CAP_USD : HARD_CAP_FACTOR * USAGE_CAP_USD;
    const hold = async (usd: number): Promise<boolean> => {
      if (!(await usage.globalReserve(admin, usd, now, opts.globalDailyCap))) return false;
      if (await usage.reserve(admin, ws, { apifyUsd: usd, estimated }, now, cap)) return true;
      await usage.globalAdd(admin, -usd, now).catch(() => null); // istek çıkmadı: global ayırma geri
      return false;
    };
    if (!(await hold(costUsd))) throw new CompetitorFetchError("budget", opts.guard ? "Monthly data budget reached" : "Monthly hard budget reached");
    try {
      // 408/429 yeniden denemesi ücretli ikinci koşudur: kendi ayırmasını alır, alamazsa denenmez.
      batch = await (opts.source ?? getProfileSource()).fetchProfiles(stale, {
        beforeRetry: () => hold(costUsd),
      });
      await store(admin, Object.values(batch.accounts), now);
      // Bulunamayan/gizli hesap negatif önbelleğe (7 gün): aynı hesap için tekrar ücretli çağrı yok.
      if (batch.missing.length) {
        await admin.from("ig_accounts").upsert(batch.missing.map((u) => ({ username: u, not_found: true, last_fetched_at: now.toISOString() })), { onConflict: "username" });
      }
    } catch (e) {
      // İade YALNIZ istek hiç çıkmadıysa (token yok gibi). Timeout/5xx/store hatasında aktör çalışmış olabilir: harcanmış sayılır.
      if (e instanceof CompetitorFetchError && e.notSent) {
        await usage.charge(admin, ws, { apifyUsd: -costUsd, estimated }, now).catch(() => null);
        await usage.globalAdd(admin, -costUsd, now).catch(() => null);
      }
      throw e;
    }
  }
  // Önbellek isabeti de deftere tahmini maliyetle yazılır: kullanıcı, başka workspace'in aynı hesabı izlediğini maliyetten
  // çıkaramasın (yan kanal). Gerçek Apify maliyeti (costUsd) isabette 0'dır.
  const hitUsd = hits.length * COST_PROFILE_USD;
  if (hitUsd > 0) await usage.charge(admin, ws, { apifyUsd: hitUsd, estimated }, now);
  const charged = costUsd + hitUsd;

  const accounts = await load(admin, wanted.filter((u) => !batch.missing.includes(u) && !negative.has(u)), now);
  return {
    accounts,
    missing: wanted.filter((u) => !accounts[u]),
    fetched: Object.keys(batch.accounts),
    cached: hits,
    costUsd,
    chargedUsd: charged,
  };
}

async function store(admin: SupabaseClient, accs: AccountSnapshot[], now: Date): Promise<void> {
  if (!accs.length) return;
  const iso = now.toISOString();
  const today = iso.slice(0, 10);
  const { error: e1 } = await admin.from("ig_accounts").upsert(
    accs.map((a) => ({
      username: a.username, followers: a.followers, follows: a.follows, posts_count: a.postsCount, bio: a.bio.slice(0, 300),
      external_url: a.externalUrl, is_private: a.isPrivate, not_found: false, related: a.related.slice(0, 20), top_hashtags: a.topHashtags,
      language: a.language, last_post_at: a.lastPostAt, last_fetched_at: iso,
    })),
    { onConflict: "username" },
  );
  if (e1) throw new Error("Could not save accounts");

  const posts = accs.flatMap((a) =>
    a.posts.map((p) => ({
      username: a.username, external_id: p.externalId, permalink: p.permalink, format: p.format, posted_at: p.postedAt, likes: p.likes,
      comments: p.comments, views: p.views, caption: p.caption.slice(0, 200), hashtags: p.hashtags, last_seen_at: iso,
    })),
  );
  // Profil aktörü izlenme vermez (views null): Reels zenginleştirmesinin yazdığı izlenme profil yenilemesinde silinmesin.
  const unknownViews = posts.filter((p) => p.views == null).map((p) => p.external_id);
  if (unknownViews.length) {
    const { data: kept } = await admin.from("ig_posts").select("external_id, views").in("external_id", unknownViews).not("views", "is", null);
    const prev = new Map(((kept ?? []) as { external_id: string; views: number }[]).map((r) => [r.external_id, r.views]));
    for (const p of posts) if (p.views == null) p.views = prev.get(p.external_id) ?? null;
  }
  if (posts.length) {
    // first_seen_at gönderilmez: yalnız ilk eklemede varsayılan işler (birikimli).
    const { error } = await admin.from("ig_posts").upsert(posts, { onConflict: "external_id" });
    if (error) throw new Error("Could not save posts");
  }
  const names = accs.map((a) => a.username);
  const cutoff = new Date(now.getTime() - POST_RETENTION_DAYS * DAY).toISOString();
  await admin.from("ig_posts").delete().in("username", names).lt("posted_at", cutoff);

  // Haftada 1 seri noktası: son nokta <7 gün önceyse eklenmez.
  const { data: series } = await admin.from("ig_follower_series").select("username, observed_on").in("username", names).order("observed_on", { ascending: false });
  const last = new Map<string, string>();
  for (const s of (series ?? []) as { username: string; observed_on: string }[]) if (!last.has(s.username)) last.set(s.username, s.observed_on);
  const points = accs
    .filter((a) => {
      const l = last.get(a.username);
      return !l || now.getTime() - new Date(l).getTime() >= SERIES_EVERY_DAYS * DAY;
    })
    .map((a) => ({ username: a.username, observed_on: today, followers: a.followers }));
  if (points.length) await admin.from("ig_follower_series").upsert(points, { onConflict: "username,observed_on", ignoreDuplicates: true });
}

async function load(admin: SupabaseClient, usernames: string[], now: Date): Promise<Record<string, AccountSnapshot>> {
  if (!usernames.length) return {};
  const [{ data: accs }, { data: posts }] = await Promise.all([
    admin.from("ig_accounts").select("*").in("username", usernames),
    admin.from("ig_posts").select("*").in("username", usernames).gte("posted_at", new Date(now.getTime() - POST_RETENTION_DAYS * DAY).toISOString()).order("posted_at", { ascending: false }),
  ]);
  const byUser = new Map<string, V2Post[]>();
  for (const p of (posts ?? []) as PostRow[]) {
    const list = byUser.get(p.username) ?? [];
    list.push({
      externalId: p.external_id, permalink: p.permalink ?? "", caption: p.caption ?? "", hashtags: p.hashtags ?? [], format: p.format ?? "image",
      postedAt: p.posted_at as string, likes: p.likes, likesHidden: p.likes == null, comments: p.comments, views: p.views,
    });
    byUser.set(p.username, list);
  }
  const out: Record<string, AccountSnapshot> = {};
  for (const a of (accs ?? []) as AccRow[]) {
    out[a.username] = {
      username: a.username, followers: a.followers ?? 0, follows: a.follows, postsCount: a.posts_count, bio: a.bio ?? "", externalUrl: a.external_url,
      isPrivate: a.is_private, related: a.related ?? [], topHashtags: a.top_hashtags ?? [], language: (a.language as "tr" | "en" | null) ?? null,
      lastPostAt: a.last_post_at, posts: byUser.get(a.username) ?? [],
    };
  }
  return out;
}

// Önbellekten havuz önseli: aynı takipçi bandındaki hesaplar (≤200) + gönderileri; <20 hesapta config.
export async function getPoolPrior(admin: SupabaseClient, format: PostFormat, followers: number, now: Date = new Date()): Promise<Prior> {
  const { lo, hi } = bandRange(followers);
  const { data: accs } = await admin.from("ig_accounts").select("username, followers").gte("followers", lo).lt("followers", hi).limit(200);
  const inBand = ((accs ?? []) as { username: string; followers: number }[]).filter((a) => followerBand(a.followers) === followerBand(followers));
  const loaded = await load(admin, inBand.map((a) => a.username), now);
  const pool: PoolAccount[] = Object.values(loaded).map((a) => ({
    followers: a.followers,
    posts: a.posts.map((p): ScorePost => ({ id: p.externalId, format: p.format, postedAt: p.postedAt, likes: p.likes, comments: p.comments, views: p.views })),
  }));
  return poolPrior(format, followers, pool);
}
