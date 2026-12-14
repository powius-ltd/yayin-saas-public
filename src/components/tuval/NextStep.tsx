"use client";

import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import type { MapModel } from "./model";

// Hattın altında (tuvalin hemen altında) sakin şerit: bağlantı bandından sıradaki adım + varsa en büyük kayıp (darboğaz oku). Yeni veri yok.
export function NextStep({ model }: { model: MapModel }) {
  const t = useTranslations("map.next");
  const loss = model.edges.find((e) => e.state === "bottleneck");
  return (
    <p className="next-step" data-testid="next-step">
      <span className="next-step-label">{t("title")}</span>
      <span className="next-step-text">
        <ArrowRight aria-hidden="true" /> {t(`band.${model.band}`)}
      </span>
      {loss && (
        <span className="next-step-loss" data-testid="next-step-loss">
          {t("loss", { from: t(`short.${loss.source}`), to: t(`short.${loss.target}`) })}
        </span>
      )}
    </p>
  );
}
