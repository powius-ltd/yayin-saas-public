import { mapZernio, type ZernioBundle, type ZernioInsights } from "./zernio-map";
import { ContentFetchError, type ContentFetcher, type OwnConnection, type OwnFetchResult } from "./types";

// Gerçek Zernio çağrıları (CONTENT_SOURCE=zernio). Bu pakette ÇAĞRILMAZ: yalnız sahte `fetch` testi var.
// Adres, başlık ve sorgu docs.zernio.com'dan (SPEC "doğrulanan" listesi); doğrulanmayanlar zernio-map.ts başında.
export const ZERNIO_BASE = "https://zernio.com/api/v1";
export const REQUEST_TIMEOUT_MS = 30_000;
const MAX_DAYS = 90; // account-insights aralığı ≤ 90 gün
const PAGE_LIMIT = 100;
const MAX_PAGES = 5;
const CONCURRENCY = 4;
// reach yalnız time_series verir; diğerleri bir günlük aralıkla total_value ile çağrılır.
const DAILY_METRICS = "views,accounts_engaged,total_interactions,follows_and_unfollows,profile_links_taps";

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

type Json = Record<string, unknown>;

async function get(path: string, params: Record<string, string>, key: string): Promise<Json> {
  const url = `${ZERNIO_BASE}${path}?${new URLSearchParams(params)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new ContentFetchError("timeout", "Zernio request timed out");
    }
    throw new ContentFetchError("failed", "Zernio request failed");
  }
  const body = ((await res.json().catch(() => ({}))) ?? {}) as Json;
  if (res.ok) return body;
  if (res.status === 401) throw new ContentFetchError("unauthorized", "Connection needs to be renewed");
  if (res.status === 429) throw new ContentFetchError("rate_limited", "Zernio rate limit reached");
  if (res.status === 402 && body.code === "analytics_addon_required") throw new ContentFetchError("addon_required", "Analytics add-on is required");
  if (res.status === 403 && body.requiresAddon) throw new ContentFetchError("addon_required", "Analytics add-on is required");
  if (res.status === 403) throw new ContentFetchError("unauthorized", "Connection needs to be renewed");
  throw new ContentFetchError("failed", `Zernio request failed (${res.status})`);
}

export async function collectBundle(conn: OwnConnection, key: string, now: Date = new Date()): Promise<ZernioBundle> {
  const accountId = conn.externalAccountId;
  if (!accountId) throw new ContentFetchError("not_configured", "No connected account");
  const days = Math.min(Math.max(conn.sinceDays ?? 30, 1), MAX_DAYS);
  const to = new Date(now.getTime() - 86_400_000); // bugünün verisi gecikmeli gelir
  const from = new Date(to.getTime() - (days - 1) * 86_400_000);
  const fromDate = isoDay(from);
  const toDate = isoDay(to);

  // Gönderiler (sayfalı). 402 burada gelirse tüm çekim addon_required olur.
  const posts: unknown[] = [];
  let hasAnalyticsAccess: boolean | undefined;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await get("/analytics", { accountId, platform: "instagram", fromDate, limit: String(PAGE_LIMIT), page: String(page) }, key);
    posts.push(...((r.posts as unknown[]) ?? []));
    hasAnalyticsAccess = r.hasAnalyticsAccess as boolean | undefined;
    const pages = Number((r.pagination as Json | undefined)?.pages ?? 1);
    if (page >= pages) break;
  }

  const reachSeries = (await get(
    "/analytics/instagram/account-insights",
    { accountId, metrics: "reach", fromDate, toDate, metricType: "time_series" },
    key,
  )) as ZernioInsights;

  const dates: string[] = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 86_400_000) dates.push(isoDay(new Date(t)));
  const dailyTotals: NonNullable<ZernioBundle["dailyTotals"]> = [];
  for (let i = 0; i < dates.length; i += CONCURRENCY) {
    const chunk = dates.slice(i, i + CONCURRENCY);
    const res = await Promise.all(
      chunk.map((date) =>
        get("/analytics/instagram/account-insights", { accountId, metrics: DAILY_METRICS, fromDate: date, toDate: date, metricType: "total_value" }, key),
      ),
    );
    res.forEach((r, j) => dailyTotals.push({ date: chunk[j], metrics: r.metrics as ZernioInsights["metrics"], unavailableMetrics: r.unavailableMetrics as ZernioInsights["unavailableMetrics"] }));
  }

  // Takipçi geçmişi add-on ister: yoksa hata değil, null (günlükte follows_and_unfollows kalır).
  let followerStats: ZernioBundle["followerStats"] = null;
  try {
    followerStats = (await get("/accounts/follower-stats", { accountIds: accountId, fromDate, toDate, granularity: "daily" }, key)) as ZernioBundle["followerStats"];
  } catch (e) {
    if (!(e instanceof ContentFetchError && e.code === "addon_required")) throw e;
  }

  // Hesap bilgisi uç noktası doğrulanmadı: kullanıcı adı bağlantıdan, takipçi sayısı geçmişin son değerinden.
  const stats = followerStats?.accounts?.[0]?.stats ?? [];
  return {
    account: { accountId, username: conn.username ?? "", followersCount: stats.at(-1)?.followers ?? null },
    analytics: { posts: posts as never, hasAnalyticsAccess },
    reachSeries,
    dailyTotals,
    followerStats,
  };
}

export const zernioFetcher: ContentFetcher = {
  async fetchOwn(conn: OwnConnection): Promise<OwnFetchResult> {
    const key = process.env.ZERNIO_API_KEY;
    if (!key) throw new ContentFetchError("not_configured", "Zernio API key is not configured");
    return mapZernio(await collectBundle(conn, key));
  },
};
