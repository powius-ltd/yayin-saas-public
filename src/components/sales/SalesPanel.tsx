"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { SalesView } from "@/lib/sales/view";
import { useMoney } from "./money";
import { SalesUpload } from "./SalesUpload";

type Props = { view: SalesView | null; open: boolean; onClose: () => void };

// Sağdan (mobilde alttan) açılan panel: bu ay özeti, para birimine göre tutar, kaynak, CSV yükleme.
export function SalesPanel({ view, open, onClose }: Props) {
  const t = useTranslations("sales");
  const format = useFormatter();
  const money = useMoney();

  return (
    <aside className={`panel${open ? " on" : ""}`} role="dialog" aria-modal="true" aria-label={t("title")} aria-hidden={!open} data-testid="sales-panel">
      <div className="panel-head">
        <h2>{t("title")}</h2>
        <button type="button" className="close" onClick={onClose} aria-label={t("close")}>
          ×
        </button>
      </div>
      <div className="panel-scroll">
        {view && (
          <>
            <section>
              <h3 className="sub-title">{t("summaryTitle")}</h3>
              <dl className="stat-grid" data-testid="sales-stats">
                <div className="stat">
                  <dt>{t("stats.count")}</dt>
                  <dd data-testid="sales-month-count">{format.number(view.monthCount)}</dd>
                </div>
                <div className="stat">
                  <dt>{t("stats.last30")}</dt>
                  <dd>{format.number(view.last30)}</dd>
                </div>
              </dl>
            </section>
            {view.monthTotals.length > 0 && (
              <section>
                <h3 className="sub-title">{t("totalsTitle")}</h3>
                <ul className="sales-totals" data-testid="sales-totals">
                  {view.monthTotals.map((c) => (
                    <li key={c.currency ?? "none"}>
                      <b>{money(c.total, c.currency)}</b>
                      <span className="muted">
                        {c.currency ?? t("noCurrency")} · {format.number(c.count)}
                      </span>
                    </li>
                  ))}
                </ul>
                {view.monthTotals.length > 1 && <p className="muted">{t("totalsHow")}</p>}
              </section>
            )}
            <section>
              <h3 className="sub-title">{t("sourceTitle")}</h3>
              <p data-testid="sales-unknown-source">{t("unknownSource", { n: view.unknownSource })}</p>
              <p className="muted">{t("sourceHow")}</p>
            </section>
          </>
        )}
        <SalesUpload />
      </div>
    </aside>
  );
}
