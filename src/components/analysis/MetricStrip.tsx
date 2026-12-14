"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { PostMetrics } from "@/lib/analysis/types";

// Kendi videoda kart başında metrik şeridi (content_items'tan; karta yazılmaz).
export function MetricStrip({ metrics }: { metrics: PostMetrics }) {
  const t = useTranslations("analysis.metrics");
  const format = useFormatter();
  const keys = ["views", "reach", "saves", "shares"] as const;
  return (
    <dl className="an-metrics" data-testid="metric-strip">
      {keys.map((k) => (
        <div key={k} className="an-metric">
          <dt>{t(k)}</dt>
          <dd>{metrics[k] == null ? "–" : format.number(metrics[k] as number, { notation: "compact", maximumFractionDigits: 1 })}</dd>
        </div>
      ))}
    </dl>
  );
}
