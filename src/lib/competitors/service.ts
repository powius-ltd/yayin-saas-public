import type { SupabaseClient } from "@supabase/supabase-js";
import { acquireLock, FETCH_TIMEOUT_MS, LOCK_TTL_MS, withTimeout as runLockTimeout } from "@/lib/run-lock";
import {
  accountRealness, finalRank, hasCta, medianCommentRatio, postRealness, scorePosts,
  type ScorePost, type SeriesPoint,
} from "@/lib/scoring";
import { getAccounts } from "./cache";
import { enrichReels, getReelSource, type EnrichOutcome } from "./enrich";
import { REEL_K_FIRST, REEL_K_REFRESH, type ReelSource } from "./reels";
import { MAX_ATTEMPTS, nextRunAfterFailure, nextRunAfterSuccess } from "./schedule";
import { CompetitorFetchError, type AccountSnapshot, type FetchErrorCode, type Frequency } from "./types";

// frequency 'auto' yalnız sunucu kararıdır (0008): izleme sıklığı son gönderi yaşına göre seçilir.
export type DueCompetitor = { id: string; workspace_id: string; username: string; frequency: Frequency | "auto"; attempts: number };
export type FetchOutcome = { ok: true; posts: number; outliers: number } | { ok: false; code: FetchErrorCode };

export { FETCH_TIMEOUT_MS, LOCK_TTL_MS };

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return runLockTimeout(p, ms, () => new CompetitorFetchError("timeout", "Fetch timed out"));
}

type PostRow = {
  competitor_id: string; workspace_id: string; external_id: string; permalink: string; caption: string; media_type: string; posted_at: string;
  like_count: number; comments_count: number; view_count: number | null; engagement: number; outlier_ratio: number | null;
  format: string; z: number; reach: number | null; quality: number | null; rank_score: number; realness: number; is_outlier: boolean; flags: string[];
};
type Analysis = { rows: PostRow[]; outliers: number; realness: ReturnType<typeof accountRealness> };

const MEDIA = { reels: "VIDEO", carousel: "CAROUSEL_ALBUM", image: "IMAGE" } as const;

// Saf: önbellek anlık görüntüsü + takipçi serisi -> gönderi satırları (skor, gerçeklik, bayraklar) + hesap gerçekliği.
export function analyze(c: DueCompetitor, acc: AccountSnapshot, series: SeriesPoint[], now: Date): Analysis {
  const sp: ScorePost[] = acc.posts.map((p) => ({ id: p.externalId, format: p.format, postedAt: p.postedAt, likes: p.likes, comments: p.comments, views: p.views }));
  const scores = scorePosts(sp, { followers: acc.followers, now });
  const real = accountRealness({
    posts: sp, followers: acc.followers, follows: acc.follows, postsCount: acc.postsCount, bioEmpty: acc.bio.trim() === "", series, now,
  });
  const medRatio = medianCommentRatio(sp);
  const rows = acc.posts.map((p, i): PostRow => {
    const s = scores[i];
    const pr = postRealness(s, real.score, { post: sp[i], medCommentRatio: medRatio, accountLowConfidence: real.lowConfidence });
    return {
      competitor_id: c.id, workspace_id: c.workspace_id, external_id: p.externalId, permalink: p.permalink, caption: p.caption.slice(0, 200),
      media_type: MEDIA[p.format], posted_at: p.postedAt, like_count: p.likes ?? 0, comments_count: p.comments, view_count: p.views,
      engagement: s.m, outlier_ratio: s.kat, format: p.format, z: s.z, reach: s.reach, quality: s.quality,
      rank_score: finalRank(s.rank, pr.score), realness: pr.score, is_outlier: s.decision === "outlier",
      flags: hasCta(p.caption) ? [...pr.flags, "sales_signal"] : pr.flags, // rozet; sıralamaya girmez
    };
  });
  return { rows, outliers: rows.filter((r) => r.is_outlier).length, realness: real };
}

// Bir rakibi önbellekten okur (bayatsa toplu çeker), skorlar, izdüşümü (competitor_posts) yazar, çalışma kaydı ve sonraki zamanı günceller.
// `admin` service rolü istemcisidir. Eylemler ve cron ortak kullanır. guard: kullanıcı tetikli girişte bütçe kapısı (cron izlemesi tavanda da sürer). Hata metni istemciye görünen sütunlara yazılmaz, yalnız kod.
export async function runCompetitorFetch(admin: SupabaseClient, c: DueCompetitor, opts: { timeoutMs?: number; guard?: boolean; reelSource?: ReelSource } = {}): Promise<FetchOutcome> {
  const startedAt = new Date();
  if (!(await acquireLock(admin, "competitors", c.id, startedAt, true))) return { ok: false, code: "busy" };

  const finish = (status: "ok" | "error", summary: string | null, error: string | null) =>
    admin.from("runs").insert({
      workspace_id: c.workspace_id, kind: "competitor_fetch", target_id: c.id, started_at: startedAt.toISOString(),
      finished_at: new Date().toISOString(), duration_ms: Date.now() - startedAt.getTime(), status, summary, error,
    });

  try {
    const got = await withTimeout(getAccounts(admin, [c.username], c.workspace_id, { now: startedAt, guard: opts.guard }), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
    const acc = got.accounts[c.username];
    if (!acc || acc.isPrivate) throw new CompetitorFetchError("not_public", "Account not found or private");

    // Reels izlenmesi (profil aktörü vermez): ilk başarılı çekimde son 12, sonra son 4 Reels. Başarısızlık profili düşürmez.
    const { data: prev } = await admin.from("competitors").select("last_run_at").eq("id", c.id).maybeSingle();
    const reels: EnrichOutcome = await withTimeout(
      enrichReels(admin, {
        ws: c.workspace_id, username: c.username, posts: acc.posts, k: prev?.last_run_at ? REEL_K_REFRESH : REEL_K_FIRST,
        source: opts.reelSource ?? getReelSource(), estimated: process.env.COMPETITOR_SOURCE !== "apify", now: startedAt,
      }),
      opts.timeoutMs ?? FETCH_TIMEOUT_MS,
    ).catch((): EnrichOutcome => {
      console.warn(`reel_enrich failed for @${c.username}:`, "timeout");
      return { ok: false, code: "timeout" };
    });

    const { data: seriesRows } = await admin.from("ig_follower_series").select("observed_on, followers").eq("username", c.username).order("observed_on");
    const series: SeriesPoint[] = ((seriesRows ?? []) as { observed_on: string; followers: number }[]).map((r) => ({ observedOn: r.observed_on, followers: r.followers }));
    const { rows, outliers, realness } = analyze(c, acc, series, startedAt);

    if (rows.length) {
      const { error } = await admin.from("competitor_posts").upsert(rows, { onConflict: "competitor_id,external_id" });
      if (error) throw new CompetitorFetchError("failed", "Could not save posts");
    }

    const now = new Date();
    await admin
      .from("competitors")
      .update({
        followers_count: acc.followers, media_count: acc.postsCount ?? 0, realness: realness.score, realness_low_conf: realness.lowConfidence,
        realness_parts: realness.parts, last_run_at: now.toISOString(), next_run_at: nextRunAfterSuccess(c.frequency, now, acc.lastPostAt).toISOString(),
        status: "ok", locked_at: null, attempts: 0, last_error: null,
      })
      .eq("id", c.id);
    const reelNote = reels.ok ? `reels ${reels.matched}` : `reels failed: ${reels.code}`; // hata sayacı: runs.summary (yalnız kod)
    await finish("ok", `${rows.length} posts, ${outliers} outliers, ${reelNote}`, null);
    return { ok: true, posts: rows.length, outliers };
  } catch (e) {
    const known = e instanceof CompetitorFetchError;
    const code: FetchErrorCode = known ? e.code : "failed";
    const message = known ? e.message : "Fetch failed"; // ham sağlayıcı/DB metni yazılmaz
    const attempts = c.attempts + 1;
    const now = new Date();
    const { next, gaveUp } = nextRunAfterFailure(c.frequency, attempts, now);
    // 3 ardışık bulunamadı/gizli: izleme durur (status paused, kod last_error'da); ücretli çağrı döngüsü kalmaz.
    const paused = code === "not_public" && attempts >= MAX_ATTEMPTS;
    await admin
      .from("competitors")
      .update({
        attempts: gaveUp ? 0 : attempts, next_run_at: (paused ? new Date(now.getTime() + 365 * 86_400_000) : next).toISOString(),
        status: paused ? "paused" : "error", locked_at: null, last_error: code,
      })
      .eq("id", c.id);
    await finish("error", null, `${code}: ${message}`);
    return { ok: false, code };
  }
}
