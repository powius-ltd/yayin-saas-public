"use client";

import "@/styles/analysis.css";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import type { AnalysisCard, AnalysisSource, PostMetrics } from "@/lib/analysis/types";
import { CardSections } from "./CardSections";
import { MetricStrip } from "./MetricStrip";
import { SourceMark, useNum } from "./parts";

type Props = { card: AnalysisCard; source: AnalysisSource; metrics?: PostMetrics; health: boolean; onClose: () => void };

const FOCUSABLE = 'button, [href], input, [tabindex]:not([tabindex="-1"])';

// Video kartı: panelin üstünde açılan iletişim kutusu (masaüstünde sağdan, 412'de alttan tam sayfa).
// Rakip ve kendi videoda aynı kart; kendi videoda başta metrik şeridi.
export function VideoCard({ card, source, metrics, health, onClose }: Props) {
  const t = useTranslations("analysis");
  const { sec } = useNum();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  // Esc yalnız kartı kapatır (panelin pencere dinleyicisine kabarmaz); Tab kart içinde döner.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  const risky = card.risk.length > 0;
  return (
    <>
      <div className="scrim on an-scrim" onClick={onClose} aria-hidden="true" />
      <div ref={ref} className="an-card" role="dialog" aria-modal="true" aria-labelledby="an-card-title" onKeyDown={onKey} data-testid="video-card">
        <div className="panel-head">
          <h2 id="an-card-title">{t("cardTitle")}</h2>
          <button ref={closeRef} type="button" className="close" onClick={onClose} aria-label={t("close")}>
            ×
          </button>
        </div>
        <div className="panel-scroll an-body">
          <p className="an-meta" data-testid="card-meta">
            <span>{t(`enum.bicim.${card.bicim}`)}</span>
            {card.sure_sn != null && <span>{sec(card.sure_sn)}</span>}
            {card.en_boy && <span>{card.en_boy}</span>}
            <span>{t(`sourceKind.${source}`)}</span>
          </p>
          <p className="an-legend">
            <SourceMark mark="olcum" /> {t("source.olcumLong")} · <SourceMark mark="model" /> {t("source.modelLong")}
          </p>
          {card.durum === "kismi" && <p className="notice" data-testid="card-partial">{t("partial")}</p>}
          {risky && (
            <p className={`notice an-risk${health ? " is-health" : ""}`} data-testid="card-risk">
              {t("riskLabel")}: {card.risk.map((r) => t(`enum.risk.${r}`)).join(", ")}
              {health && <span className="an-health-note" data-testid="health-note"> {t("healthNote")}</span>}
            </p>
          )}
          {source === "own" && metrics && <MetricStrip metrics={metrics} />}
          <CardSections card={card} />
          <p className="an-foot muted" data-testid="card-foot">{t("foot")}</p>
        </div>
      </div>
    </>
  );
}
