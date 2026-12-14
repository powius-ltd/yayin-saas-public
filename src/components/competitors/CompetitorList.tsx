"use client";

import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { fetchCompetitorNow, removeCompetitor } from "@/app/competitor-actions";
import { RealnessBadge } from "./RealnessBadge";
import type { CompetitorRow } from "./types";

type Props = { competitors: CompetitorRow[]; selectedId: string | null; onSelect: (id: string) => void; onAdd: () => void };

export function CompetitorList({ competitors, selectedId, onSelect, onAdd }: Props) {
  const t = useTranslations("competitors");
  const format = useFormatter();
  const [busy, setBusy] = useState<{ id: string; op: "fetch" | "remove" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const run = (id: string, op: "fetch" | "remove") => {
    setError(null);
    setBusy({ id, op });
    start(async () => {
      try {
        const res = op === "fetch" ? await fetchCompetitorNow(id) : await removeCompetitor(id);
        if (!res.ok) setError(res.error);
      } catch {
        setError("failed");
      }
      setBusy(null);
    });
  };

  return (
    <section>
      <h3 className="sub-title">{t("listTitle")}</h3>
      {error && (
        <p className="notice is-error" role="alert" data-testid="list-error">
          {t(`errors.${error}`)}
        </p>
      )}
      <ul className="comp-list" data-testid="competitor-list">
        {competitors.map((c) => {
          // Bu oturumdaki işlem ya da başka yerde (cron, başka sekme) süren çekim: düğmeler kilitli.
          const isBusy = busy?.id === c.id;
          const running = c.status === "running";
          const locked = isBusy || running || busy !== null;
          return (
            <li key={c.id} className={`comp-row${c.id === selectedId ? " is-selected" : ""}`}>
              <button type="button" className="comp-main" onClick={() => onSelect(c.id)} aria-pressed={c.id === selectedId}>
                <b>@{c.username}</b>
                <span className="muted">
                  {c.followers_count != null ? t("followers", { n: format.number(c.followers_count) }) : "–"} · {t(`freq.${c.frequency}`)}
                </span>
                <RealnessBadge score={c.realness} lowConf={c.realness_low_conf} note />
                <span className="muted">
                  {c.last_run_at
                    ? t("lastRun", { date: format.dateTime(new Date(c.last_run_at), { dateStyle: "medium", timeStyle: "short" }) })
                    : t("never")}
                </span>
                {(c.status === "error" || c.status === "paused") && c.last_error && <span className="row-error">{t(`errors.${c.last_error}`)}</span>}
                {c.status === "paused" && <span className="row-error" data-testid="paused-note">{t("paused")}</span>}
                {running && <span className="muted">{t("fetching")}</span>}
              </button>
              <div className="comp-actions">
                <button type="button" className="btn" disabled={locked} onClick={() => run(c.id, "fetch")} data-testid="fetch-now">
                  {(isBusy && busy?.op === "fetch") || running ? t("fetching") : t("fetchNow")}
                </button>
                <button type="button" className="btn" disabled={locked} onClick={() => run(c.id, "remove")} data-testid="remove">
                  {isBusy && busy?.op === "remove" ? t("removing") : t("remove")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn btn-primary add-more" onClick={onAdd} disabled={busy !== null} data-testid="open-add">
        {t("add")}
      </button>
    </section>
  );
}
