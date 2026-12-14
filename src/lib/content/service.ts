import type { SupabaseClient } from "@supabase/supabase-js";
import { nextRunAfterFailure, nextRunAfterSuccess } from "@/lib/competitors/schedule";
import { acquireLock, FETCH_TIMEOUT_MS, withTimeout } from "@/lib/run-lock";
import { scoreOwnPosts } from "./score";
import { getContentFetcher } from "./source";
import { ContentFetchError, type ContentErrorCode } from "./types";

export type DueConnection = {
  id: string;
  workspace_id: string;
  attempts: number;
  external_account_id: string | null;
  external_profile_id: string | null;
  username: string | null;
  last_run_at: string | null;
};
export type OwnFetchOutcome = { ok: true; posts: number; days: number; outliers: number } | { ok: false; code: ContentErrorCode | "busy" };

const FIRST_FILL_DAYS = 30; // ilk bağlantıda geriye dönük doldurma
const REFRESH_DAYS = 7; // sonraki günlük koşular (veri gecikmesi payı)

// Bir bağlantının içeriğini çeker, skorlar, yazar; runs kaydı ve sonraki zamanı günceller.
// `admin` service rolü istemcisidir. Güvenlik: connections.last_error ve runs.error'a yalnız hata KODU yazılır
// (sağlayıcının ham metni kullanıcıya görünen satıra sızmaz).
export async function runOwnContentFetch(
  admin: SupabaseClient,
  c: DueConnection,
  opts: { timeoutMs?: number } = {},
): Promise<OwnFetchOutcome> {
  const startedAt = new Date();
  if (!(await acquireLock(admin, "connections", c.id, startedAt, false))) return { ok: false, code: "busy" };

  const finish = (status: "ok" | "error", summary: string | null, error: string | null) =>
    admin.from("runs").insert({
      workspace_id: c.workspace_id,
      kind: "own_content_fetch",
      target_id: c.id,
      started_at: startedAt.toISOString(),
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt.getTime(),
      status,
      summary,
      error,
    });

  try {
    const { profile, posts, daily } = await withTimeout(
      getContentFetcher().fetchOwn({
        externalAccountId: c.external_account_id,
        externalProfileId: c.external_profile_id,
        username: c.username,
        sinceDays: c.last_run_at ? REFRESH_DAYS : FIRST_FILL_DAYS,
      }),
      opts.timeoutMs ?? FETCH_TIMEOUT_MS,
      () => new ContentFetchError("timeout", "Fetch timed out"),
    );
    const followers =
      profile.followersCount ??
      [...daily].reverse().find((d) => d.followerCount != null)?.followerCount ??
      null;
    const scored = new Map(scoreOwnPosts(posts, followers).map((s) => [s.externalId, s]));
    const outliers = [...scored.values()].filter((s) => s.isOutlier).length;

    if (posts.length) {
      const { error } = await admin.from("content_items").upsert(
        posts.map((p) => ({
          connection_id: c.id,
          workspace_id: c.workspace_id,
          external_id: p.externalId,
          permalink: p.permalink,
          caption: p.caption.slice(0, 200),
          media_type: p.mediaType,
          posted_at: p.postedAt,
          thumbnail_url: p.thumbnailUrl,
          views: p.views,
          reach: p.reach,
          likes: p.likes,
          comments: p.comments,
          saves: p.saves,
          shares: p.shares,
          avg_watch_ms: p.avgWatchMs,
          engagement: scored.get(p.externalId)?.engagement ?? null,
          outlier_ratio: scored.get(p.externalId)?.outlierRatio ?? null,
        })),
        { onConflict: "connection_id,external_id" },
      );
      if (error) throw new ContentFetchError("failed", "Could not save posts");
    }
    if (daily.length) {
      const { error } = await admin.from("metrics_daily").upsert(
        daily.map((d) => ({
          connection_id: c.id,
          workspace_id: c.workspace_id,
          date: d.date,
          reach: d.reach,
          views: d.views,
          accounts_engaged: d.accountsEngaged,
          total_interactions: d.totalInteractions,
          follows_and_unfollows: d.followsAndUnfollows,
          follower_count: d.followerCount,
          profile_links_taps: d.profileLinksTaps,
        })),
        { onConflict: "connection_id,date" },
      );
      if (error) throw new ContentFetchError("failed", "Could not save metrics");
    }

    const now = new Date();
    await admin
      .from("connections")
      .update({
        username: profile.username || c.username,
        status: "active",
        last_run_at: now.toISOString(),
        next_run_at: nextRunAfterSuccess("daily", now).toISOString(),
        locked_at: null,
        attempts: 0,
        last_error: null,
      })
      .eq("id", c.id);
    await finish("ok", `${posts.length} posts, ${daily.length} days, ${outliers} outliers`, null);
    return { ok: true, posts: posts.length, days: daily.length, outliers };
  } catch (e) {
    const code: ContentErrorCode = e instanceof ContentFetchError ? e.code : "failed";
    const attempts = c.attempts + 1;
    const now = new Date();
    const { next, gaveUp } = nextRunAfterFailure("daily", attempts, now);
    await admin
      .from("connections")
      .update({
        attempts: gaveUp ? 0 : attempts,
        next_run_at: next.toISOString(),
        status: "error",
        locked_at: null,
        last_error: code,
      })
      .eq("id", c.id);
    await finish("error", null, code);
    return { ok: false, code };
  }
}
