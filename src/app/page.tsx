import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { signOut } from "@/app/actions";
import type { CompetitorRow, OutlierPost } from "@/components/competitors/types";
import { QualityChip } from "@/components/profile/QualityChip";
import { AccountMenu } from "@/components/AccountMenu";
import { AnalysisProvider } from "@/components/analysis/AnalysisContext";
import { loadAnalysisData } from "@/components/analysis/load";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { buildModel } from "@/components/tuval/model";
import { Tuval } from "@/components/tuval/Tuval";
import { buildContentView, windowStart, type ConnectionRow, type DailyRow, type ItemRow } from "@/lib/content/view";
import { loadProfileView, SKIP_COOKIE } from "@/lib/profile/read";
import { loadSalesView } from "@/lib/sales/store";
import { createClient } from "@/lib/supabase/server";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const demo = process.env.NODE_ENV !== "production" && (await searchParams).demo === "1";
  const t = await getTranslations();
  const supabase = await createClient();
  // RLS: yalnız kullanıcının üyesi olduğu workspace döner.
  // Profil yoksa ve "Şimdilik geç" denmediyse başlangıç akışına (YAY-13).
  const profileView = await loadProfileView(supabase);
  if (!profileView.profile && !(await cookies()).has(SKIP_COOKIE)) redirect("/baslangic");
  const { data: ws } = await supabase.from("workspaces").select("id, name").limit(1).maybeSingle();
  const { data: comps } = await supabase
    .from("competitors")
    .select("id, username, followers_count, last_run_at, frequency, status, last_error, realness, realness_low_conf")
    .order("created_at");
  const { data: outliers } = await supabase
    .from("competitor_posts")
    .select("id, competitor_id, permalink, posted_at, like_count, comments_count, view_count, outlier_ratio, realness, flags, rank_score")
    .eq("is_outlier", true)
    .order("rank_score", { ascending: false });
  const { data: conn } = await supabase
    .from("connections")
    .select("id, username, status, last_error, last_run_at")
    .neq("status", "disconnected")
    .maybeSingle();
  let content = null;
  if (conn) {
    const since = windowStart();
    const { data: items } = await supabase
      .from("content_items")
      .select("external_id, permalink, media_type, posted_at, thumbnail_url, views, reach, likes, comments, saves, shares, outlier_ratio")
      .eq("connection_id", conn.id)
      .gte("posted_at", since)
      .order("posted_at", { ascending: false })
      .limit(200);
    const { data: daily } = await supabase
      .from("metrics_daily")
      .select("date, reach, views, accounts_engaged, total_interactions, follows_and_unfollows, follower_count, profile_links_taps")
      .eq("connection_id", conn.id)
      .gte("date", since.slice(0, 10))
      .order("date");
    content = buildContentView(conn as ConnectionRow, (items ?? []) as ItemRow[], (daily ?? []) as DailyRow[]);
  }
  // YAY-14: video analizi işleri + kota + tablo kümeleri (RLS: analysis_jobs istemci select is_member).
  const analysis = await loadAnalysisData(supabase, { health: profileView.profile?.health_segment === true, connectionId: conn?.id ?? null });
  // YAY-21: satış kutusu (RLS: sales_rows istemci select is_member; toplama sales_daily RPC).
  const sales = ws ? await loadSalesView(supabase, ws.id) : null;
  const model = buildModel({ competitors: (comps ?? []) as CompetitorRow[], content, sales });
  const bandKey = { connect: "focus", fetching: "focusFetching", error: "focusError", connected: "focusConnected" }[model.band];

  return (
    <>
      <header className="topbar">
        {model.health != null && (
          <div className="health">
            <span className="health-label">{t("topbar.health")}</span>
            <span className="health-num">{model.health}</span>
          </div>
        )}
        <p className="focus">{t.rich(`topbar.${bandKey}`, { b: (c) => <b>{c}</b> })}</p>
        <div className="meta">
          <QualityChip view={profileView} />
          <AccountMenu label={t("topbar.account")}>
            {ws?.name && <span className="account-ws" data-testid="workspace-name" title={ws.name}>{ws.name}</span>}
            <LanguageSwitch />
            <form action={signOut}>
              <button className="account-out">{t("topbar.signOut")}</button>
            </form>
          </AccountMenu>
        </div>
      </header>

      <main className="map" aria-label={t("map.aria")}>
        <AnalysisProvider data={analysis}>
        <Tuval competitors={(comps ?? []) as CompetitorRow[]} outliers={(outliers ?? []) as OutlierPost[]} content={content}
          sales={sales}
          demo={demo}
          meta={{
            pendingCandidates: profileView.candidates.length,
            usageLevel: profileView.usageLevel,
            inspirationEnabled: process.env.INSPIRATION_ENABLED !== "0",
          }}
        />
        </AnalysisProvider>
        {!content && <p className="hint">{t("map.hint")}</p>}
      </main>
    </>
  );
}
