"use client";

import { useTranslations } from "next-intl";
import { BAND_REAL, LOW_CONF_PLUSMINUS } from "@/lib/scoring/config";

export function bandOfScore(score: number): "good" | "warn" | "bad" {
  return score >= BAND_REAL.good ? "good" : score >= BAND_REAL.warn ? "warn" : "bad";
}

// Gerçeklik rozeti: bant rengi, düşük güvende "62 ±15". Hesap satırında alt satır eklenir (note).
export function RealnessBadge({ score, lowConf, note = false }: { score: number | null; lowConf: boolean; note?: boolean }) {
  const t = useTranslations("competitors");
  if (score == null) return null;
  const band = bandOfScore(score);
  return (
    <span className="real-wrap">
      <span className={`badge is-${band}`} data-testid="realness-badge" data-band={band}>
        {t("realnessLabel")} {lowConf ? t("realnessLow", { n: score, d: LOW_CONF_PLUSMINUS }) : score} · {t(`realBand.${band}`)}
      </span>
      {note && <span className="muted real-note" data-testid="realness-note">{t("realnessNote")}</span>}
    </span>
  );
}
