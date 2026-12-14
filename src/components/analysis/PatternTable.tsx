"use client";

import "@/styles/analysis.css";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { patternTable, type PatternRow } from "@/lib/analysis/frequency";
import type { AnalysisCard } from "@/lib/analysis/types";
import { useAnalysis } from "./AnalysisContext";
import { useNum } from "./parts";

type Kind = "competitor" | "own";
const UNIT: Record<string, "sec" | "items"> = { kanca_tip: "sec", cta_tur: "sec", yapi_sablon: "items" };

// "Tutanlarda ne var": tutan gönderilerin betimlerinde hangi öğe kaç kez geçiyor. Sayım; neden-sonuç, puan, tahmin yok.
export function PatternTable({ kind }: { kind: Kind }) {
  const t = useTranslations("analysis.pattern");
  const te = useTranslations("analysis.enum");
  const ctx = useAnalysis();
  const { n1 } = useNum();
  const [bicim, setBicim] = useState<"reels" | "carousel">("reels");
  const [openRow, setOpenRow] = useState<string | null>(null);

  const cards = useMemo(() => {
    if (!ctx) return [];
    const ids = new Set(ctx.data.sets[kind]);
    return ctx.data.jobs.filter((j) => ids.has(j.id) && j.card).map((j) => j.card as AnalysisCard);
  }, [ctx, kind]);
  const health = ctx?.data.health ?? false;
  const rows = useMemo(() => patternTable(cards, { bicim, health }), [cards, bicim, health]);
  if (!ctx) return null;
  const n = cards.filter((c) => c.bicim === bicim && c.durum === "tam").length;

  const label = (r: PatternRow) => (r.deger === "var" ? t(`oge.${r.oge}`) : `${t(`oge.${r.oge}`)}: ${te(`${r.oge}.${r.deger}`)}`);
  const avg = (r: PatternRow) => (r.ort == null ? null : UNIT[r.oge] === "items" ? t("avgItems", { n: n1(r.ort) }) : t("avgSec", { n: n1(r.ort) }));

  return (
    <section className="an-pattern" data-testid={`pattern-${kind}`}>
      <h3 className="sub-title">{t(`title.${kind}`)}</h3>
      <p className="muted an-pattern-sub" data-testid="pattern-sub">{t("sub", { n })}</p>
      <div className="tabs" role="group" aria-label={t("tabsAria")}>
        {(["reels", "carousel"] as const).map((b) => (
          <button key={b} type="button" aria-pressed={bicim === b} className={`tab${bicim === b ? " is-on" : ""}`} onClick={() => { setBicim(b); setOpenRow(null); }}>
            {te(`bicim.${b}`)}
          </button>
        ))}
      </div>
      {n === 0 ? (
        <p className="muted" data-testid="pattern-empty">{t(`empty.${kind}`)}</p>
      ) : (
        <>
          {n < 5 && <p className="an-low" data-testid="pattern-low">{t("lowSample", { n })}</p>}
          {rows.length === 0 ? (
            <p className="muted" data-testid="pattern-none">{t("none")}</p>
          ) : (
            <ul className="an-prows" data-testid="pattern-rows">
              {rows.map((r) => {
                const key = `${r.oge}:${r.deger}`;
                const expanded = openRow === key;
                return (
                  <li key={key} className={`an-prow${r.saglikNotu ? " is-health" : ""}`} data-testid="pattern-row">
                    <button type="button" className="an-prow-btn" aria-expanded={expanded} onClick={() => setOpenRow(expanded ? null : key)}>
                      <span className="an-prow-label">{label(r)}</span>
                      <span className="an-prow-k" data-testid="pattern-k">{t("kOfN", { k: r.k, n: r.n })}</span>
                      {avg(r) && <span className="muted an-prow-avg">{avg(r)}</span>}
                    </button>
                    {r.saglikNotu && <p className="an-health-note" data-testid="pattern-health">{t("healthNote")}</p>}
                    {expanded && (
                      <ul className="an-prow-posts" data-testid="pattern-posts">
                        {r.shortcodes.map((code) => {
                          const job = ctx.jobByShortcode(code);
                          return (
                            <li key={code}>
                              {job?.card ? (
                                <button type="button" className="link-btn" onClick={() => ctx.openCard({ jobId: job.id })}>
                                  {t("openPost", { code })}
                                </button>
                              ) : (
                                <span className="muted">{code}</span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
