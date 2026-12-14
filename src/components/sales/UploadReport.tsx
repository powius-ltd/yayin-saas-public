"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { SalesImportReport } from "@/app/sales-actions";
import type { RowError } from "@/lib/sales/import";

// Son yüklemenin sonucu: eklenen, zaten olan, okunamayan (kod başına sayı + ilk satır numaraları).
export function UploadReport({ report: r }: { report: SalesImportReport }) {
  const t = useTranslations("sales");
  const format = useFormatter();
  const errs = Object.entries(r.errors) as [RowError, { count: number; lines: number[] }][];

  return (
    <div className="sales-report" role="status" data-testid="sales-report">
      <h4 className="form-title">{t("report.title")}</h4>
      <p className="muted">{t("report.template", { t: t(`templates.${r.template}`), n: format.number(r.total) })}</p>
      <p data-testid="sales-report-inserted">{t("report.inserted", { n: r.inserted })}</p>
      {r.duplicates > 0 && <p data-testid="sales-report-duplicates">{t("report.duplicates", { n: r.duplicates })}</p>}
      {r.errorCount > 0 && (
        <>
          <p className="row-error" data-testid="sales-report-errors">{t("report.errors", { n: r.errorCount })}</p>
          <ul className="sales-errors">
            {errs.map(([code, e]) => (
              <li key={code}>
                {t(`rowErrors.${code}`)}: {format.number(e.count)} <span className="muted">({t("report.lines", { lines: e.lines.join(", ") })})</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
