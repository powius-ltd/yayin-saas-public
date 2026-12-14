"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { AnalysisSource } from "@/lib/analysis/types";
import { PanelPortal } from "@/components/tuval/PanelPortal";
import type { AnalysisData, JobRow, OpenCard } from "./types";
import { VideoCard } from "./VideoCard";

type Ctx = {
  data: AnalysisData;
  jobFor: (source: AnalysisSource, postId: string) => JobRow | undefined;
  jobByShortcode: (shortcode: string) => JobRow | undefined;
  openCard: (o: OpenCard) => void;
};

const AnalysisCtx = createContext<Ctx | null>(null);
// Sağlayıcı yoksa (başka sayfa) null: düğme ve tablo çizilmez.
export const useAnalysis = () => useContext(AnalysisCtx);

const POLL_MS = 4000; // sırada/inceleniyor iş varken sayfa verisini tazele (işçi ayrı süreç)

export function AnalysisProvider({ data, children }: { data: AnalysisData; children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState<OpenCard | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pending = data.jobs.some((j) => j.status === "queued" || j.status === "running");

  useEffect(() => {
    if (!pending) return;
    const id = window.setInterval(() => router.refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [pending, router]);

  const openCard = useCallback((o: OpenCard) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(o);
  }, []);
  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus(); // odak açan öğeye döner
  }, []);

  const value = useMemo<Ctx>(() => {
    const bySource = new Map(data.jobs.map((j) => [`${j.source}:${j.postId}`, j]));
    const byCode = new Map(data.jobs.map((j) => [j.shortcode, j]));
    return {
      data,
      jobFor: (source, postId) => bySource.get(`${source}:${postId}`),
      jobByShortcode: (code) => byCode.get(code),
      openCard,
    };
  }, [data, openCard]);

  const job = open ? data.jobs.find((j) => j.id === open.jobId) : undefined;
  return (
    <AnalysisCtx.Provider value={value}>
      {children}
      {job?.card && (
        <PanelPortal>
          <VideoCard card={job.card} source={job.source} metrics={open?.metrics} health={data.health} onClose={close} />
        </PanelPortal>
      )}
    </AnalysisCtx.Provider>
  );
}
