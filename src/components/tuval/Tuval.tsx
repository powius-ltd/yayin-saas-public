"use client";

import "@xyflow/react/dist/style.css";
import "@/styles/tuval.css";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Background, BackgroundVariant, Panel, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ZoomSlider } from "@/components/zoom-slider";
import type { BoxMeta, CompetitorRow, OutlierPost } from "@/components/competitors/types";
import type { ContentView } from "@/lib/content/view";
import type { SalesView } from "@/lib/sales/view";
import { TuvalProvider } from "./context";
import { FlowEdge, type FlowEdgeType } from "./FlowEdge";
import { FlowNode, type FlowNodeData } from "./FlowNode";
import { extent, handles, NODE_H, NODE_W, positions, type Orientation } from "./layout";
import { buildModel, DEMO, type NodeId } from "./model";
import { NextStep } from "./NextStep";

const NODE_TYPES = { box: FlowNode };
const EDGE_TYPES = { flow: FlowEdge };
const IDS: NodeId[] = ["competitors", "content", "followers", "request", "sales"];

function useMedia(query: string, server: boolean) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => server,
  );
}

type Props = { competitors: CompetitorRow[]; outliers: OutlierPost[]; content: ContentView | null; sales?: SalesView | null; meta: BoxMeta; demo?: boolean };

// Hareketli tuval: yalnız pan/zoom (sürükleme yok). Paneller PanelPortal ile tuvalin dışında.
export function Tuval({ competitors, outliers, content, sales = null, meta, demo = false }: Props) {
  const t = useTranslations("map");
  const format = useFormatter();
  const wide = useMedia("(min-width: 801px)", true);
  const coarse = useMedia("(pointer: coarse)", false);
  // Radix Slider SSR/istemci farkı hidrasyon uyarısı verir: yalnız istemcide çiz.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [touchPan, setTouchPan] = useState(false);
  const orientation: Orientation = wide ? "horizontal" : "vertical";
  const model = useMemo(() => buildModel({ competitors, content, sales, ...(demo ? DEMO : {}) }), [competitors, content, sales, demo]);

  const rateText = (r: number | null) => (r == null ? t("canvas.noData") : `%${format.number(r * 100, { maximumFractionDigits: 1 })}`);
  const { nodes, edges } = useMemo(() => {
    const pos = positions(orientation);
    const edgeBy = new Map(model.edges.map((e) => [e.source, e]));
    const label = (e: (typeof model.edges)[number] | undefined) => {
      if (!e) return "";
      if (e.id === "competitors-content") return t("competitorsArrow");
      const r = e.rate == null ? "%–" : rateText(e.rate);
      const base = e.id === "followers-request" ? `${t("requestArrow")}\n${r}` : r;
      return e.state === "bottleneck" ? `${base}\n${t("canvas.bottleneck")}` : base;
    };
    const nodes: Node[] = IDS.map((id) => ({
      id, type: "box", position: pos[id], draggable: false, selectable: false, connectable: false,
      initialWidth: NODE_W, initialHeight: NODE_H, style: { width: NODE_W },
      data: { id, state: model.states[id], rateLabel: label(edgeBy.get(id)), bottleneck: model.edges.some((e) => e.state === "bottleneck" && e.target === id) } satisfies FlowNodeData["data"],
    }));
    const edges: Edge[] = model.edges.map((e) => {
      const h = handles(orientation, e.source);
      return { id: e.id, type: "flow", source: e.source, target: e.target, sourceHandle: `s-${h.s}`, targetHandle: `t-${h.t}`, selectable: false, focusable: false, data: { state: e.state } } satisfies FlowEdgeType;
    });
    return { nodes, edges };
  }, [model, orientation, t, format]); // eslint-disable-line react-hooks/exhaustive-deps

  const interactive = !coarse || touchPan;
  return (
    <TuvalProvider value={{ competitors, outliers, meta, content, sales, model, orientation, demo }}>
      <div className="tuval-frame">
        <div className={`tuval${interactive ? "" : " page-scroll"}`} data-testid="tuval" data-orientation={orientation}>
          {demo && <span className="sample-badge">{t("canvas.sample")}</span>}
          <ReactFlow
            key={orientation}
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            panOnDrag={interactive}
            zoomOnScroll={false}
            zoomOnPinch={interactive}
            zoomOnDoubleClick={false}
            preventScrolling={false}
            minZoom={0.6}
            maxZoom={1.5}
            translateExtent={extent(orientation)}
            fitView
            fitViewOptions={
              // xyflow 13: sayı padding piksel; oran için "5%" yazılır. Yatay: hepsi sığar. Dikey (mobil): Rakipler + İçerik üstte, okunur boyda (zoom ≤ 1); gerisi kaydırılır.
              orientation === "horizontal"
                ? { minZoom: 0.6, maxZoom: 1, padding: { top: "4%", x: "3%", bottom: "72px" } } // alt: yakınlaştırma çubuğu kutuyu örtmesin
                : { minZoom: 0.6, maxZoom: 1, padding: "5%", nodes: [{ id: "competitors" }, { id: "content" }] }
            }
            aria-label={t("aria")}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--grid-dot)" />
            {mounted && <ZoomSlider position="bottom-right" orientation={wide ? "horizontal" : "vertical"} />}
            {mounted && coarse && (
              <Panel position="bottom-left">
                <Button type="button" variant={touchPan ? "default" : "outline"} aria-pressed={touchPan} onClick={() => setTouchPan((v) => !v)} data-testid="touch-pan">
                  {touchPan ? t("canvas.touchPanOn") : t("canvas.touchPan")}
                </Button>
              </Panel>
            )}
          </ReactFlow>
        </div>
        <NextStep model={model} />
      </div>
    </TuvalProvider>
  );
}
