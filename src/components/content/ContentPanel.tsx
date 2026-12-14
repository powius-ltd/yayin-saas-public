"use client";

import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { disconnectInstagram, refreshContent } from "@/app/content-actions";
import { PatternTable } from "@/components/analysis/PatternTable";
import type { ContentView } from "@/lib/content/view";
import { TopPosts } from "./TopPosts";

type Props = { view: ContentView; open: boolean; onClose: () => void };

// Sağdan (mobilde alttan) açılan panel: özet, içerik→takipçi oku, en iyi 5, yenile/kaldır.
export function ContentPanel({ view, open, onClose }: Props) {
  const t = useTranslations("content");
  const format = useFormatter();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"refresh" | "remove" | null>(null);
  const [, start] = useTransition();
  const { connection: c, summary: s } = view;
  const n = (v: number) => format.number(v);

  const run = (op: "refresh" | "remove") => {
    setError(null);
    setBusy(op);
    start(async () => {
      try {
        const res = op === "refresh" ? await refreshContent() : await disconnectInstagram();
        if (!res.ok) setError(res.error);
        else if (op === "remove") onClose();
      } catch {
        setError("failed");
      }
      setBusy(null);
      setConfirming(false);
    });
  };

  const stats: [string, string][] = [
    ["views", n(s.views)], ["reach", n(s.reach)], ["likes", n(s.likes)],
    ["comments", n(s.comments)], ["saves", n(s.saves)], ["shares", n(s.shares)],
  ];

  return (
    <aside className={`panel${open ? " on" : ""}`} role="dialog" aria-modal="true" aria-label={t("title")} aria-hidden={!open} data-testid="content-panel">
      <div className="panel-head">
        <h2>{t("title")}</h2>
        <button type="button" className="close" onClick={onClose} aria-label={t("close")}>
          ×
        </button>
      </div>
      <div className="panel-scroll">
        {(error || (c.status === "error" && c.last_error)) && (
          <p className="notice is-error" role="alert" data-testid="content-panel-error">
            {t(`errors.${error ?? c.last_error}`)}
          </p>
        )}
        <section>
          <h3 className="sub-title">{t("summaryTitle")}</h3>
          <dl className="stat-grid" data-testid="content-stats">
            {stats.map(([k, v]) => (
              <div key={k} className="stat">
                <dt>{t(`stats.${k}`)}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            <div className="stat">
              <dt>{t("stats.followers")}</dt>
              <dd data-testid="content-follower-delta">
                {s.followerDelta == null ? "–" : format.number(s.followerDelta, { signDisplay: "exceptZero" })}
              </dd>
            </div>
          </dl>
          {s.followerDelta == null && (
            <p className="muted" data-testid="content-follower-hint">{t("followerNeeds")}</p>
          )}
        </section>
        <section>
          <h3 className="sub-title">{t("rateTitle")}</h3>
          <p className="rate" data-testid="content-rate">
            {view.rate == null ? "–" : `%${format.number(view.rate * 100, { maximumFractionDigits: 1 })}`}
          </p>
          <p className="muted">{t("rateHow")}</p>
        </section>
        <TopPosts posts={view.top} />
        <PatternTable kind="own" />
        <section className="panel-actions">
          <p className="muted" data-testid="content-last-run">
            {c.last_run_at ? t("lastRun", { date: format.dateTime(new Date(c.last_run_at), { dateStyle: "medium", timeStyle: "short" }) }) : t("never")}
          </p>
          <div className="comp-actions">
            <button type="button" className="btn" disabled={busy !== null} onClick={() => run("refresh")} data-testid="content-refresh">
              {busy === "refresh" ? t("refreshing") : t("refresh")}
            </button>
            {confirming ? (
              <>
                <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => run("remove")} data-testid="content-disconnect-confirm">
                  {busy === "remove" ? t("removing") : t("confirmRemove")}
                </button>
                <button type="button" className="btn" disabled={busy !== null} onClick={() => setConfirming(false)}>
                  {t("cancel")}
                </button>
              </>
            ) : (
              <button type="button" className="btn" disabled={busy !== null} onClick={() => setConfirming(true)} data-testid="content-disconnect">
                {t("disconnect")}
              </button>
            )}
          </div>
          {confirming && <p className="muted">{t("removeWarn")}</p>}
        </section>
      </div>
    </aside>
  );
}
