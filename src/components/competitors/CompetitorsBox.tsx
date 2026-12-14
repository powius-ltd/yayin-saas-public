"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { PatternTable } from "@/components/analysis/PatternTable";
import { NodeIcon } from "@/components/tuval/NodeIcon";
import { PanelPortal } from "@/components/tuval/PanelPortal";
import { AddCompetitorForm } from "./AddCompetitorForm";
import { CompetitorList } from "./CompetitorList";
import { OutlierList } from "./OutlierList";
import type { BoxMeta, CompetitorRow, OutlierPost } from "./types";

type Props = { competitors: CompetitorRow[]; outliers: OutlierPost[]; meta: BoxMeta };

// Harita kutusu + sağdan (mobilde alttan) açılan panel.
export function CompetitorsBox({ competitors, outliers, meta }: Props) {
  const t = useTranslations("competitors");
  const tm = useTranslations("map");
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const [tab, setTab] = useState<"mine" | "inspiration">("mine");
  const empty = competitors.length === 0;
  const scored = competitors.filter((c) => c.realness != null);
  const avgRealness = scored.length ? Math.round(scored.reduce((s, c) => s + (c.realness as number), 0) / scored.length) : null;
  const selected = competitors.find((c) => c.username === selectedName) ?? competitors[0];
  const showForm = adding || empty;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const openPanel = (form: boolean) => {
    setAdding(form);
    setOpen(true);
  };

  return (
    <>
      {empty ? (
        <div className="node off">
          <span className="node-top">
            <NodeIcon id="competitors" />
            <span className="node-name">{tm("nodes.competitors.name")}</span>
          </span>
          <span className="node-num">–</span>
          <span className="node-status">{tm("nodes.competitors.status")}</span>
          <button type="button" className="btn connect" data-testid="competitors-add" onClick={() => openPanel(true)}>
            {t("add")}
          </button>
        </div>
      ) : (
        <button type="button" className="node node-btn" data-testid="competitors-node" onClick={() => openPanel(false)}>
          <span className="node-top">
            <NodeIcon id="competitors" />
            <span className="node-name">{tm("nodes.competitors.name")}</span>
          </span>
          <span className="node-num">{competitors.length}</span>
          <span className="node-status" data-testid="competitors-summary">
            {t("summary", { n: competitors.length, m: outliers.length })}
          </span>
          {avgRealness != null && (
            <span className="node-status" data-testid="competitors-realness">{t("realnessAvg", { n: avgRealness })}</span>
          )}
        </button>
      )}

      <PanelPortal>
      <div className={`scrim${open ? " on" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
      <aside className={`panel${open ? " on" : ""}`} role="dialog" aria-modal="true" aria-label={t("title")} aria-hidden={!open} data-testid="competitors-panel">
        <div className="panel-head">
          <h2>{t("title")}</h2>
          <button type="button" className="close" onClick={() => setOpen(false)} aria-label={t("close")}>
            ×
          </button>
        </div>
        <div className="panel-scroll">
          {meta.inspirationEnabled && (
            <div className="tabs" role="tablist" aria-label={t("tabs.aria")} data-testid="box-tabs">
              {(["mine", "inspiration"] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tab${tab === k ? " is-on" : ""}`} onClick={() => setTab(k)}>
                  {t(`tabs.${k}`)}
                </button>
              ))}
            </div>
          )}
          {meta.usageLevel !== "ok" && <p className="notice" data-testid="budget-text">{t(`budget.${meta.usageLevel}`)}</p>}
          {meta.pendingCandidates > 0 && (
            <div className="suggest-card" data-testid="suggestion-card">
              <b>{t("suggestionTitle", { n: meta.pendingCandidates })}</b>
              <Link href="/baslangic" className="btn">{t("suggestionCta")}</Link>
            </div>
          )}
          {meta.inspirationEnabled && tab === "inspiration" ? (
            <p className="muted" data-testid="inspiration-empty">{t("inspirationEmpty")}</p>
          ) : showForm ? (
            <AddCompetitorForm
              canGoBack={!empty}
              onBack={() => setAdding(false)}
              onAdded={(username) => {
                setAdding(false);
                setSelectedName(username);
              }}
            />
          ) : (
            <>
              <CompetitorList
                competitors={competitors}
                selectedId={selected?.id ?? null}
                onSelect={(id) => setSelectedName(competitors.find((c) => c.id === id)?.username ?? null)}
                onAdd={() => setAdding(true)}
              />
              {selected && <OutlierList competitor={selected} posts={outliers.filter((p) => p.competitor_id === selected.id)} />}
              <PatternTable kind="competitor" />
            </>
          )}
        </div>
      </aside>
      </PanelPortal>
    </>
  );
}
