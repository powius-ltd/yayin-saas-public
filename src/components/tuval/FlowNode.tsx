"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { useTranslations } from "next-intl";
import { BaseNode } from "@/components/base-node";
import { NodeStatusIndicator, type NodeStatus } from "@/components/node-status-indicator";
import { useTuvalCtx } from "./context";
import type { NodeId, NodeState } from "./model";
import { NodeBody } from "./NodeBody";

export type FlowNodeData = Node<{ id: NodeId; state: NodeState; rateLabel?: string; bottleneck?: boolean }, "box">;

const GLYPH: Record<NodeState, string> = { initial: "○", loading: "◌", success: "✓", error: "!" };
const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];
const hidden = { opacity: 0, pointerEvents: "none" as const };

// React Flow UI: BaseNode + NodeStatusIndicator (border). Durum ayrıca metin + simgeyle okunur.
// Arkada sıcak ışık (hâle) + yere değen gölge: kutunun ağırlığı. Darboğazın hedef kutusunda hâle kırmızı ve nefes alır.
export function FlowNode({ data }: NodeProps<FlowNodeData>) {
  const t = useTranslations("map.state");
  const tc = useTranslations("map.canvas");
  const { orientation } = useTuvalCtx();
  const status: NodeStatus = data.state === "initial" ? "initial" : data.state;
  return (
    <div className="flow-node" data-state={data.state} data-bottleneck={data.bottleneck ? "true" : undefined} data-testid={`flow-node-${data.id}`} data-orientation={orientation}>
      <span className="node-halo" aria-hidden="true" />
      <span className="node-contact" aria-hidden="true" />
      <NodeStatusIndicator status={status}>
        <BaseNode className={data.state === "initial" ? "border-dashed bg-muted" : undefined} tabIndex={-1}>
          <NodeBody id={data.id} state={data.state} />
        </BaseNode>
      </NodeStatusIndicator>
      <span className="state-badge" data-state={data.state}>
        <span aria-hidden="true">{GLYPH[data.state]}</span> {t(data.state)}
      </span>
      {data.bottleneck && <span className="state-badge" data-state="bottleneck">{tc("bottleneck")}</span>}
      {SIDES.map((p) => (
        <span key={p}>
          <Handle type="source" id={`s-${p}`} position={p} isConnectable={false} style={hidden} />
          <Handle type="target" id={`t-${p}`} position={p} isConnectable={false} style={hidden} />
        </span>
      ))}
    </div>
  );
}
