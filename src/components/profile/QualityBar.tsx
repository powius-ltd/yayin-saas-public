"use client";

import { useTranslations } from "next-intl";
import type { QualityResult } from "@/lib/scoring";

// "Öneri kalitesi %72" çubuğu + tek ipucu ("+N için: <alan>").
export function QualityBar({ quality }: { quality: QualityResult }) {
  const t = useTranslations("profile");
  return (
    <section className="quality" data-testid="quality-bar">
      <div className="quality-head">
        <b data-testid="quality-value">{t("qualityValue", { n: quality.quality })}</b>
        <span className="muted">{t(`qualityBand.${quality.band}`)}</span>
      </div>
      <div className="bar" role="progressbar" aria-label={t("quality")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={quality.quality}>
        <span className="bar-fill" style={{ width: `${quality.quality}%` }} />
      </div>
      {quality.hint && (
        <p className="muted" data-testid="quality-hint">
          {t("qualityHint", { n: quality.hint.gain, field: t(`qualityFields.${quality.hint.field}`) })}
        </p>
      )}
    </section>
  );
}
