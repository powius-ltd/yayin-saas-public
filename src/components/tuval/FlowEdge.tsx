"use client";

import { MarkerType, type Edge, type EdgeProps } from "@xyflow/react";
import { AnimatedSvgEdge } from "@/components/animated-svg-edge";
import { DataEdge } from "@/components/data-edge";
import type { AnimatedSvgEdge as AnimatedSvgEdgeType } from "@/components/animated-svg-edge";
import type { EdgeState } from "./model";

export type FlowEdgeType = Edge<{ state: EdgeState }, "flow">;

// React Flow UI: DataEdge (oran etiketi, kaynak düğüm verisinden) + aktifken AnimatedSvgEdge (akan nokta).
// Darboğaz: kırmızı + kalın. Kurulmamış: gri kesik çizgi. Uç: açık ok başı (taslak).
export function FlowEdge(props: EdgeProps<FlowEdgeType>) {
  const state = props.data?.state ?? "idle";
  const style =
    state === "bottleneck"
      ? { stroke: "var(--danger)", strokeWidth: "var(--edge-bottleneck-w)", strokeLinecap: "round" as const }
      : state === "off"
        ? { stroke: "var(--arrow)", strokeWidth: "var(--edge-w)", strokeDasharray: "5 6" }
        : { stroke: "var(--arrow)", strokeWidth: "var(--edge-w)" };
  const markerEnd = { type: MarkerType.ArrowClosed, color: state === "bottleneck" ? "var(--danger)" : "var(--arrow)" };
  const common = { ...props, style, markerEnd: undefined } as unknown as EdgeProps<DataEdge>;
  return (
    <>
      <DataEdge {...common} markerEnd={`url(#${props.id}-arrow)`} data={{ key: "rateLabel", path: "smoothstep", state }} />
      <defs>
        <marker id={`${props.id}-arrow`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path d="M1 1 L9 5 L1 9" fill="none" stroke={markerEnd.color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>
      {state === "active" && (
        <AnimatedSvgEdge
          {...(common as unknown as EdgeProps<AnimatedSvgEdgeType>)}
          data={{ duration: 2.4, direction: "forward", path: "smoothstep", repeat: "indefinite", shape: "circle" }}
        />
      )}
    </>
  );
}
