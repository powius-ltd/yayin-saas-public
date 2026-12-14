"use client";

import { useTranslations } from "next-intl";
import type { Anatomi } from "@/lib/analysis/types";
import { useNum } from "./parts";

// Anatomi zaman şeridi: bölümler rol rengiyle, video süresine göre yerleşir (boşluk boş kalır).
// Renk tek taşıyıcı değil: şerit süs (aria-hidden), aynı bilgi altındaki listede metin olarak var.
export function AnatomyStrip({ anatomi, sure }: { anatomi: Anatomi; sure: number }) {
  const t = useTranslations("analysis");
  const { range, pct } = useNum();
  const pos = (v: number) => `${Math.max(0, Math.min(100, (v / sure) * 100))}%`;
  return (
    <div className="an-anatomy" data-testid="anatomy">
      <div className="an-strip" aria-hidden="true">
        {anatomi.bolumler.map((b, i) => (
          <span key={i} className={`an-seg is-${b.rol}`} style={{ left: pos(b.bas_sn), width: `calc(${pos(b.bit_sn - b.bas_sn)} - var(--seg-gap))` }} />
        ))}
      </div>
      <ol className="an-seg-list">
        {anatomi.bolumler.map((b, i) => (
          <li key={i} data-testid="anatomy-section">
            <span className={`an-dot is-${b.rol}`} aria-hidden="true" />
            <span className="an-seg-time">{range(b.bas_sn, b.bit_sn)}</span>
            <b>{t(`enum.rol.${b.rol}`)}</b>
            {b.is && <span className="muted">{b.is}</span>}
          </li>
        ))}
      </ol>
      {(anatomi.deger_oran != null || anatomi.satis_oran != null) && (
        <p className="an-ratio" data-testid="anatomy-ratio">
          {t("anatomy.value")} <b>{pct(anatomi.deger_oran) ?? "–"}</b> · {t("anatomy.sales")} <b>{pct(anatomi.satis_oran) ?? "–"}</b>
        </p>
      )}
    </div>
  );
}
