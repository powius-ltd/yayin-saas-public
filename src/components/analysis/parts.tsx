"use client";

import type { ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { KAYNAK_ALANLARI, type Kaynak } from "@/lib/analysis/schema";
import type { AnalysisCard } from "@/lib/analysis/types";

// Kartın küçük yapı taşları: kaynak işareti, bölüm, satır, sayı biçimi.
export type Mark = "olcum" | "model" | "karma";

// Alan anahtarlarının kaynağı (kartın kaynak haritası, yoksa sabit harita): hepsi Y/A → ölçüm, hepsi M → model, karışık → karma.
export function markOf(card: AnalysisCard, keys: string[]): Mark {
  const set = new Set(keys.map((k) => (card.kaynak?.[k] ?? KAYNAK_ALANLARI[k] ?? "M") as Kaynak).map((k) => (k === "M" ? "model" : "olcum")));
  return set.size > 1 ? "karma" : set.has("olcum") ? "olcum" : "model";
}

export function SourceMark({ mark }: { mark: Mark }) {
  const t = useTranslations("analysis.source");
  return (
    <span className={`an-src is-${mark}`} title={t(`${mark}Long`)} data-testid="source-mark" data-mark={mark}>
      {t(mark)}
    </span>
  );
}

export function Section({ title, mark, children, testId }: { title: string; mark?: Mark; children: ReactNode; testId?: string }) {
  return (
    <section className="an-sec" data-testid={testId}>
      <h3 className="an-sec-title">
        <span>{title}</span>
        {mark && <SourceMark mark={mark} />}
      </h3>
      {children}
    </section>
  );
}

// Değer yoksa satır çizilmez.
export function Row({ label, value, mark }: { label: string; value: ReactNode; mark?: Mark }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="an-row">
      <dt>{label}</dt>
      <dd>
        {value}
        {mark && <SourceMark mark={mark} />}
      </dd>
    </div>
  );
}

export function useNum() {
  const format = useFormatter();
  const t = useTranslations("analysis");
  const n1 = (v: number) => format.number(v, { maximumFractionDigits: 1 });
  return {
    n1,
    sec: (v: number | null | undefined) => (v == null ? null : t("sec", { n: n1(v) })),
    range: (a: number, b: number) => t("range", { a: n1(a), b: n1(b) }),
    pct: (v: number | null | undefined) => (v == null ? null : format.number(v, { style: "percent", maximumFractionDigits: 0 })),
  };
}
