import type { SupabaseClient } from "@supabase/supabase-js";
import { COST_PROFILE_USD, COST_SEARCH_USD, DISCOVERY_PROFILE_CAP, usage } from "@/lib/billing/usage";
import {
  accountRealness, foldTr, pickSuggestions, stemKeywords,
  type CandidateInput, type CandidateScore, type SeriesPoint, type UserSide,
} from "@/lib/scoring";
import { apifyDiscovery, HASHTAG_LIMIT, SEARCH_LIMIT } from "./apify-search";
import { apifyFixtureDiscovery } from "./apify-fixture";
import { getAccounts } from "./cache";
import { MAX_COMPETITORS } from "./schedule";
import { runCompetitorFetch, type DueCompetitor } from "./service";
import { CompetitorFetchError, type AccountSnapshot, type DiscoverySource, type FetchHooks } from "./types";

export const HASHTAG_SEEDS = 3; // tahmin
export const KEYWORD_SEEDS = 3; // tahmin

export type DiscoveryError = "no_profile" | "budget" | "failed";
export type DiscoveryResult = { ok: true; candidates: number; batch: number } | { ok: false; code: DiscoveryError };

export function getDiscoverySource(): DiscoverySource {
  return process.env.COMPETITOR_SOURCE === "apify" ? apifyDiscovery : apifyFixtureDiscovery;
}

// Keşif tahmini: kendi hesap + izlenen (≤5, önbellek isabeti dahil deftere yazılır) + ≤30 profil, artı tohum çağrıları.
// Apify arama/hashtag sonuç başına ücretler: tohum maliyeti istenen limit × birim (dönen tekil kullanıcı adı sayısı değil).
export const seedUsd = (limit: number) => limit * COST_SEARCH_USD;
export function estimateDiscoveryUsd(): number {
  return (1 + MAX_COMPETITORS + DISCOVERY_PROFILE_CAP) * COST_PROFILE_USD + HASHTAG_SEEDS * seedUsd(HASHTAG_LIMIT) + KEYWORD_SEEDS * seedUsd(SEARCH_LIMIT);
}

type ProfileRow = { ig_username: string | null; keywords: string[]; language: string | null };
const isEstimated = () => process.env.COMPETITOR_SOURCE !== "apify";

// Aday keşfi: tohumlar (related, hashtag, arama, onaylı rakibin related'ı) -> ön eleme ≤30 -> önbellek -> aday puanı -> 8 öneri.
// Sıra: kapı (ayırma) önce, çağrı sonra; her ücretli çağrı kendi ayırmasıyla. Yenilemede (refresh) önceki öneriler tekrar çıkmaz.
export async function runDiscovery(
  admin: SupabaseClient,
  ws: string,
  opts: { now?: Date; refresh?: boolean; source?: DiscoverySource } = {},
): Promise<DiscoveryResult> {
  const now = opts.now ?? new Date();
  const startedAt = new Date();
  const log = (status: "ok" | "error", summary: string | null, error: string | null) =>
    admin.from("runs").insert({
      workspace_id: ws, kind: "competitor_discovery", started_at: startedAt.toISOString(), finished_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt.getTime(), status, summary, error,
    });
  const fail = async (code: DiscoveryError): Promise<DiscoveryResult> => {
    await log("error", null, code);
    return { ok: false, code };
  };

  const { data: prof } = await admin.from("business_profiles").select("ig_username, keywords, language").eq("workspace_id", ws).maybeSingle();
  const profile = prof as ProfileRow | null;
  if (!profile?.ig_username) return fail("no_profile");

  // Bütçe: ≥%80 yeni öneri kapalı; harcama tavanı aşıyorsa hiç çağrı yok.
  // Kapı atomik: tam tahmin (profiller + tohum çağrıları, limit × birim) ÖNCE ayrılır (eşzamanlı N istek tavanı aşamaz).
  // Tohum payı bu ayırmanın içindedir: çağrı çıkınca o pay harcanmış sabitlenir (seedKept); iş bitince yalnız kalan bırakılır.
  // Gerçek profil harcaması getAccounts ile ayrıca yazılır.
  const st = await usage.state(admin, ws, now);
  const est = estimateDiscoveryUsd();
  let seedKept = 0;
  if (st.level !== "ok" || !(await usage.reserve(admin, ws, { apifyUsd: est, estimated: isEstimated() }, now))) return fail("budget");

  try {
    const src = opts.source ?? getDiscoverySource();
    const me = (await getAccounts(admin, [profile.ig_username], ws, { now, guard: true })).accounts[profile.ig_username];
    if (!me || me.isPrivate) return fail("failed");

    const { data: comps } = await admin.from("competitors").select("username").eq("workspace_id", ws);
    const monitored = ((comps ?? []) as { username: string }[]).map((r) => r.username);
    const { data: prev } = await admin.from("competitor_candidates").select("username, status, batch").eq("workspace_id", ws);
    const prevRows = (prev ?? []) as { username: string; status: string; batch: number }[];
    const rejected = prevRows.filter((r) => r.status === "rejected").map((r) => r.username);
    const seen = new Set(prevRows.map((r) => r.username)); // önerilmiş/onaylanmış/reddedilmiş: yeni turda tekrar çıkmaz
    const batch = Math.max(0, ...prevRows.map((r) => r.batch)) + 1;

    // Tohum listeleri: kullanıcı adı -> tohum türleri
    const seeds = new Map<string, Set<string>>();
    const add = (names: string[], kind: string) => {
      for (const n of names) (seeds.get(n) ?? seeds.set(n, new Set()).get(n)!).add(kind);
    };
    add(me.related, "related");
    // Tohum çağrısı: ÖNCE global sigorta (limit × birim; workspace payı yukarıdaki ayırmada); alınamazsa tohum atlanır.
    // Çağrı çıktıysa tutar sonuçtan bağımsız harcanmış sayılır (zaman aşımı/5xx dahil); iade YALNIZ istek hiç çıkmadıysa (notSent).
    // 408/429 yeniden denemesi ücretli ikinci koşudur: ÖNCE global sigorta + workspace payı (kullanıcı tavanı) ayrılır; biri
    // reddederse tekrar yok. Ayrılan pay deftere harcanmış yazılmış kalır (est dışı; finally yalnız est artığını bırakır).
    const retryHold = (usd: number): FetchHooks => ({
      beforeRetry: async () => {
        if (!(await usage.globalReserve(admin, usd, now))) return false;
        if (await usage.reserve(admin, ws, { apifyUsd: usd, estimated: isEstimated() }, now)) return true;
        await usage.globalAdd(admin, -usd, now).catch(() => null); // istek çıkmadı: global ayırma geri
        return false;
      },
    });
    const seedCall = async (limit: number, fn: (hooks: FetchHooks) => Promise<string[]>): Promise<string[]> => {
      const usd = seedUsd(limit);
      if (!(await usage.globalReserve(admin, usd, now))) return [];
      try {
        const r = await fn(retryHold(usd));
        seedKept += usd;
        return r.slice(0, limit);
      } catch (e) {
        if (e instanceof CompetitorFetchError && e.notSent) await usage.globalAdd(admin, -usd, now).catch(() => null);
        else seedKept += usd;
        return []; // tek tohum hatası keşfi düşürmez
      }
    };
    for (const tag of me.topHashtags.slice(0, HASHTAG_SEEDS)) add(await seedCall(HASHTAG_LIMIT, (h) => src.hashtagAuthors(tag, h)), "hashtag");
    for (const kw of profile.keywords.slice(0, KEYWORD_SEEDS)) add(await seedCall(SEARCH_LIMIT, (h) => src.searchUsers(kw, h)), "search");
    if (monitored.length) {
      const mon = await getAccounts(admin, monitored, ws, { now, guard: true });
      for (const a of Object.values(mon.accounts)) add(a.related, "competitor_related");
    }

    const exclude = new Set([me.username, ...monitored, ...seen]);
    const pool = [...seeds.entries()]
      .filter(([u]) => !exclude.has(u))
      .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
      .slice(0, DISCOVERY_PROFILE_CAP)
      .map(([u]) => u);

    const got = await getAccounts(admin, pool, ws, { now, guard: true });
    const { data: seriesRows } = await admin.from("ig_follower_series").select("username, observed_on, followers").in("username", Object.keys(got.accounts));
    const seriesBy = new Map<string, SeriesPoint[]>();
    for (const r of (seriesRows ?? []) as { username: string; observed_on: string; followers: number }[]) {
      (seriesBy.get(r.username) ?? seriesBy.set(r.username, []).get(r.username)!).push({ observedOn: r.observed_on, followers: r.followers });
    }

    const toInput = (a: AccountSnapshot): CandidateInput => {
      const last30 = a.posts.filter((p) => now.getTime() - new Date(p.postedAt).getTime() <= 30 * 86_400_000).length;
      const real = accountRealness({
        posts: a.posts.map((p) => ({ id: p.externalId, format: p.format, postedAt: p.postedAt, likes: p.likes, comments: p.comments, views: p.views })),
        followers: a.followers, follows: a.follows, postsCount: a.postsCount, bioEmpty: a.bio.trim() === "", series: seriesBy.get(a.username) ?? [], now,
      });
      return {
        username: a.username, followers: a.followers, keywords: stemKeywords([a.bio, ...a.topHashtags]), hashtags: a.topHashtags.map(foldTr),
        language: a.language, postsLast30: last30, lastPostAt: a.lastPostAt, isPrivate: a.isPrivate, seeds: [...(seeds.get(a.username) ?? [])],
        realness: real.score,
      };
    };
    const user: UserSide = {
      username: me.username, followers: me.followers, keywords: stemKeywords([...profile.keywords]), hashtags: me.topHashtags.map(foldTr),
      language: profile.language ?? me.language,
    };
    const picks = pickSuggestions(Object.values(got.accounts).map(toInput), user, { now, self: me.username, monitored, rejected });

    // Yenilemede (ya da yeni turda) eski bekleyen öneriler silinir; reddedilen/onaylananlar kalır.
    await admin.from("competitor_candidates").delete().eq("workspace_id", ws).eq("status", "suggested");
    if (picks.length) {
      const { error } = await admin.from("competitor_candidates").insert(
        picks.map((p: CandidateScore) => ({
          workspace_id: ws, username: p.username, score: Math.round(p.score * 1000) / 1000, grp: p.group,
          reasons: p.reasons.map((r) => ({ key: r.key, value: Math.round(r.value * 1000) / 1000, detail: r.detail })), seeds: p.seeds, status: "suggested", batch,
        })),
      );
      if (error) return fail("failed");
    }
    await log("ok", `${picks.length} candidates`, null);
    return { ok: true, candidates: picks.length, batch };
  } catch {
    return fail("failed"); // ham hata metni yazılmaz
  } finally {
    await usage.charge(admin, ws, { apifyUsd: -(est - seedKept), estimated: isEstimated() }, now).catch(() => null);
  }
}

export type AcceptResult = { ok: true; added: number } | { ok: false; error: "limit" | "invalid" | "auth" };

// Seçilenleri rakip yapar (toplam ≤5): source=suggested, frequency=auto, ilk çekim (önbellekten, gerçek maliyet $0).
// `ws` oturumdan çözülmüş ve adayları RLS ile doğrulanmış workspace'tir (çağıran eylem sorumlu).
export async function acceptCandidatesFor(admin: SupabaseClient, ws: string, usernames: string[]): Promise<AcceptResult> {
  const wanted = [...new Set(usernames.map((u) => u.trim().toLowerCase()).filter(Boolean))];
  if (!wanted.length) return { ok: false, error: "invalid" };
  const { data: cands } = await admin.from("competitor_candidates").select("username").eq("workspace_id", ws).eq("status", "suggested").in("username", wanted);
  const valid = ((cands ?? []) as { username: string }[]).map((c) => c.username);
  if (valid.length !== wanted.length) return { ok: false, error: "invalid" };
  const { count } = await admin.from("competitors").select("id", { count: "exact", head: true }).eq("workspace_id", ws);
  if ((count ?? 0) + valid.length > MAX_COMPETITORS) return { ok: false, error: "limit" };

  let added = 0;
  for (const username of valid) {
    const { data: row, error } = await admin
      .from("competitors")
      .insert({ workspace_id: ws, username, frequency: "auto", source: "suggested" })
      .select("id, workspace_id, username, frequency, attempts")
      .single();
    if (error?.code === "23514") return { ok: false, error: "limit" };
    if (error && error.code !== "23505") continue;
    await admin.from("competitor_candidates").update({ status: "accepted" }).eq("workspace_id", ws).eq("username", username);
    if (row) {
      added++;
      await runCompetitorFetch(admin, row as DueCompetitor, { guard: true });
    }
  }
  return { ok: true, added };
}

export async function rejectCandidateFor(admin: SupabaseClient, ws: string, username: string): Promise<boolean> {
  const { data } = await admin
    .from("competitor_candidates").update({ status: "rejected" })
    .eq("workspace_id", ws).eq("username", username.trim().toLowerCase()).eq("status", "suggested").select("id");
  return (data?.length ?? 0) > 0;
}

// ≥%80'de yeni öneri kapalı (arayüz de buna bakar).
export async function canSuggestMore(admin: SupabaseClient, ws: string, now: Date = new Date()): Promise<boolean> {
  return (await usage.state(admin, ws, now)).level === "ok"; // Apify + LLM toplamı
}
