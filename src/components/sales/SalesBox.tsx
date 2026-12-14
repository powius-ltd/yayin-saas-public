"use client";

import "@/styles/content.css";
import "@/styles/sales.css";
import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { SalesView } from "@/lib/sales/view";
import { NodeIcon } from "@/components/tuval/NodeIcon";
import { PanelPortal } from "@/components/tuval/PanelPortal";
import { Sparkline } from "@/components/tuval/Sparkline";
import { SalesPanel } from "./SalesPanel";
import { useMoney } from "./money";

// Harita kutusu (boş: silik + CSV yükle; dolu: bu ay adet, tutar, 30 gün çizgi) + panel.
// Panel iki durumda da aynı yerde: yükleme sonrası kutu dolunca panel ve son yükleme raporu kapanmaz.
export function SalesBox({ view }: { view: SalesView | null }) {
  const t = useTranslations("sales");
  const tm = useTranslations("map");
  const format = useFormatter();
  const money = useMoney();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const top = view?.monthTotals[0];
  const status = !view
    ? tm("nodes.sales.status")
    : !top
      ? t("noneThisMonth")
      : [money(top.total, top.currency), view.monthTotals.length > 1 ? t("moreCurrencies", { n: view.monthTotals.length - 1 }) : null].filter(Boolean).join(" · ");

  return (
    <>
      {view ? (
        <button type="button" className="node node-btn" data-testid="sales-node" onClick={() => setOpen(true)}>
          <span className="node-top">
            <NodeIcon id="sales" />
            <span className="node-name">{tm("nodes.sales.name")}</span>
          </span>
          <span className="node-num" data-testid="sales-num">{format.number(view.monthCount)}</span>
          <span className="node-unit">{t("unit")}</span>
          <span className="node-status" data-testid="sales-summary">{status}</span>
          <Sparkline values={view.spark} />
        </button>
      ) : (
        <div className="node off">
          <span className="node-top">
            <NodeIcon id="sales" />
            <span className="node-name">{tm("nodes.sales.name")}</span>
          </span>
          <span className="node-num">–</span>
          <span className="node-status">{status}</span>
          <button type="button" className="btn connect" data-testid="sales-open" onClick={() => setOpen(true)}>
            {t("upload")}
          </button>
        </div>
      )}
      <PanelPortal>
        <div className={`scrim${open ? " on" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
        <SalesPanel view={view} open={open} onClose={() => setOpen(false)} />
      </PanelPortal>
    </>
  );
}
