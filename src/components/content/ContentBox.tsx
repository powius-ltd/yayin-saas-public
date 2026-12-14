"use client";

import "@/styles/content.css";
import { useEffect, useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { connectInstagram } from "@/app/content-actions";
import type { ContentView } from "@/lib/content/view";
import { NodeIcon } from "@/components/tuval/NodeIcon";
import { PanelPortal } from "@/components/tuval/PanelPortal";
import { Sparkline } from "@/components/tuval/Sparkline";
import { ContentPanel } from "./ContentPanel";

type Props = { view: ContentView | null };

// Harita kutusu (boş: silik + Bağla; dolu: son 30 gün izlenme) + panel.
export function ContentBox({ view }: Props) {
  const t = useTranslations("content");
  const tm = useTranslations("map");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const connect = () => {
    setError(null);
    start(async () => {
      try {
        const res = await connectInstagram();
        if (!res.ok) setError(res.error);
        else if (res.authUrl) window.location.assign(res.authUrl);
      } catch {
        setError("failed");
      }
    });
  };

  if (!view) {
    return (
      <div className="node off">
        <span className="node-top">
          <NodeIcon id="content" />
          <span className="node-name">{tm("nodes.content.name")}</span>
        </span>
        <span className="node-num">–</span>
        <span className="node-status">{tm("nodes.content.status")}</span>
        <button type="button" className="btn connect" data-testid="content-connect" onClick={connect} disabled={pending} aria-live="polite">
          {pending ? t("connecting") : tm("connect")}
        </button>
        {error && (
          <p className="notice is-error" role="alert" data-testid="content-error">
            {t(`errors.${error}`)}
          </p>
        )}
      </div>
    );
  }

  const { connection: c, summary } = view;
  const broken = c.status === "error" && c.last_error;
  const fetched = c.last_run_at != null;
  const num = fetched ? format.number(summary.views, { notation: "compact", maximumFractionDigits: 1 }) : "–";

  return (
    <>
      <button type="button" className="node node-btn" data-testid="content-node" onClick={() => setOpen(true)}>
        <span className="node-top">
          <NodeIcon id="content" />
          <span className="node-name">{tm("nodes.content.name")}</span>
        </span>
        <span className="node-num" data-testid="content-num">{num}</span>
        {fetched && <span className="node-unit">{t("unit")}</span>}
        <span className={`node-status${broken ? " is-error" : ""}`} data-testid="content-summary">
          {broken ? t(`errors.${c.last_error}`) : fetched ? t("summary", { n: summary.reelsCount, m: summary.highlights }) : t("fetching")}
        </span>
        {fetched && !broken && <Sparkline values={view.spark?.views} />}
      </button>
      <PanelPortal>
        <div className={`scrim${open ? " on" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
        <ContentPanel view={view} open={open} onClose={() => setOpen(false)} />
      </PanelPortal>
    </>
  );
}
