"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AnalyzeButton } from "@/components/analysis/AnalyzeButton";
import { BAND_KAT } from "@/lib/scoring/config";
import { httpsHref } from "./links";
import { bandOfScore } from "./RealnessBadge";
import type { CompetitorRow, OutlierPost } from "./types";

const TOP = 5; // kutuda ilk 5
const bandOfKat = (k: number) => (k >= BAND_KAT.red ? "10x" : k >= BAND_KAT.purple ? "5x" : "2x");
const FLAGS = ["early", "low_conf", "suspicious", "sales_signal"] as const;

export function OutlierList({ competitor, posts }: { competitor: CompetitorRow; posts: OutlierPost[] }) {
  const t = useTranslations("competitors");
  const format = useFormatter();
  const [showHidden, setShowHidden] = useState(false);
  const n = (v: number) => format.number(v);
  // Sıralama sunucuda (rank_score = skor·gerçeklik). G_p<30 varsayılan gizli; kullanıcı açar.
  const ranked = [...posts].sort((a, b) => (b.rank_score ?? 0) - (a.rank_score ?? 0));
  const visible = ranked.filter((p) => !p.flags.includes("hidden")).slice(0, TOP);
  const hidden = ranked.filter((p) => p.flags.includes("hidden"));

  const card = (p: OutlierPost) => {
    const href = httpsHref(p.permalink);
    return (
      <li key={p.id} className="post-row" data-testid="outlier-post">
        <span className={`ratio chip-kat is-${bandOfKat(p.outlier_ratio)}`} data-testid="kat-chip">
          {t("times", { ratio: format.number(p.outlier_ratio, { maximumFractionDigits: 1 }) })}
        </span>
        <div className="post-meta">
          <span className="muted">{p.posted_at ? format.dateTime(new Date(p.posted_at), { dateStyle: "medium" }) : "–"}</span>
          <span>
            {t("likes", { n: n(p.like_count) })} · {t("comments", { n: n(p.comments_count) })}
            {p.view_count != null && ` · ${t("views", { n: n(p.view_count) })}`}
          </span>
        </div>
        <div className="chip-row">
          {p.realness != null && (
            <span className={`badge is-${bandOfScore(p.realness)}`} data-testid="post-realness">{t("realnessLabel")} {p.realness}</span>
          )}
          {FLAGS.filter((f) => p.flags.includes(f)).map((f) => (
            <span key={f} className={`badge${f === "suspicious" ? " is-bad" : ""}`} data-testid={`flag-${f}`}>{t(`flags.${f}`)}</span>
          ))}
        </div>
        {href && (
          <a className="link-btn" href={href} target="_blank" rel="noopener noreferrer">{t("open")}</a>
        )}
        <AnalyzeButton source="competitor" postId={p.id} />
      </li>
    );
  };

  return (
    <section>
      <h3 className="sub-title">{t("outliersTitle", { name: competitor.username })}</h3>
      {visible.length === 0 && hidden.length === 0 ? (
        <p className="muted" data-testid="no-outliers">{competitor.last_run_at ? t("noOutliers") : t("notFetchedYet")}</p>
      ) : (
        <ul className="post-list" data-testid="outlier-list">{visible.map(card)}</ul>
      )}
      {hidden.length > 0 && (
        <>
          <button type="button" className="link-btn" aria-expanded={showHidden} onClick={() => setShowHidden((s) => !s)} data-testid="hidden-toggle">
            {t("hiddenPosts", { n: hidden.length })} · {showHidden ? t("hideHidden") : t("showHidden")}
          </button>
          {showHidden && <ul className="post-list" data-testid="hidden-list">{hidden.map(card)}</ul>}
        </>
      )}
    </section>
  );
}
