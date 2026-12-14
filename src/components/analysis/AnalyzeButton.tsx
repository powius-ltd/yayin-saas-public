"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { requestAnalysis } from "@/app/analysis-actions";
import type { AnalysisSource, PostMetrics } from "@/lib/analysis/types";
import { useAnalysis } from "./AnalysisContext";

type Props = { source: AnalysisSource; postId: string; metrics?: PostMetrics };

// "Bu videoyu analiz et": iş yoksa düğme; varsa durum çipi (sırada · inceleniyor · hazır · başarısız · kota doldu).
// Hazırsa "Kartı aç". İş durumu sayfa verisinden gelir (sağlayıcı sırada iş varken tazeler).
export function AnalyzeButton({ source, postId, metrics }: Props) {
  const t = useTranslations("analysis");
  const ctx = useAnalysis();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!ctx || !ctx.data.analyzable.includes(postId)) return null;
  const job = ctx.jobFor(source, postId);
  const status = job?.status ?? "none";

  const request = () => {
    setError(null);
    start(async () => {
      try {
        const res = await requestAnalysis(source, postId);
        if (!res.ok) setError(res.error);
      } catch {
        setError("failed");
      }
    });
  };

  const ready = (status === "done" || status === "partial") && job?.card;
  const canRequest = status === "none" || status === "failed";
  return (
    <div className="an-action" data-testid="analyze" data-status={status}>
      {status !== "none" && (
        <span className={`an-chip is-${status}`} data-testid="analyze-status" aria-live="polite">
          {t(`status.${status}`)}
        </span>
      )}
      {ready && (
        <button type="button" className="btn an-btn" data-testid="analysis-open" onClick={() => ctx.openCard({ jobId: job.id, metrics })}>
          {t("openCard")}
        </button>
      )}
      {canRequest && !ctx.data.quotaFull && (
        <button type="button" className="btn an-btn" data-testid="analyze-request" disabled={busy} onClick={request}>
          {busy ? t("requesting") : status === "failed" ? t("retry") : t("request")}
        </button>
      )}
      {((canRequest && ctx.data.quotaFull) || status === "skipped_quota") && (
        <p className="an-msg muted" data-testid="analyze-quota">{t("quotaFull")}</p>
      )}
      {error && (
        <p className="an-msg is-error" role="alert" data-testid="analyze-error">{t(`errors.${error}`)}</p>
      )}
    </div>
  );
}
