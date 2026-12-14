import type { NodeId } from "./model";

// Otomatik yerleşim (sürükleme yok): tek yerden. Genişlik --node-w ile aynı.
export const NODE_W = 210;
export const NODE_H = 224; // kutu yüksekliği sabit (tuval.css --node-h ile aynı): oklar düz hizalanır
const GAP_X = 130;
const GAP_Y = 90;
export type Orientation = "horizontal" | "vertical";

const ORDER: NodeId[] = ["content", "followers", "request", "sales"];

// Yatay: Rakipler İçerik'in üstünde, zincir soldan sağa. Dikey: tek sütun, Rakipler en üstte.
export function positions(o: Orientation): Record<NodeId, { x: number; y: number }> {
  const pos = {} as Record<NodeId, { x: number; y: number }>;
  if (o === "horizontal") {
    pos.competitors = { x: 0, y: 0 };
    ORDER.forEach((id, i) => (pos[id] = { x: i * (NODE_W + GAP_X), y: NODE_H + GAP_Y + 20 }));
  } else {
    pos.competitors = { x: 0, y: 0 };
    ORDER.forEach((id, i) => (pos[id] = { x: 0, y: (i + 1) * (NODE_H + GAP_Y) }));
  }
  return pos;
}

// Kenar bağlantı yönleri: yatay zincirde sağ→sol, Rakipler→İçerik alt→üst; dikey her yerde alt→üst.
export function handles(o: Orientation, source: NodeId): { s: "right" | "bottom"; t: "left" | "top" } {
  return o === "horizontal" && source !== "competitors" ? { s: "right", t: "left" } : { s: "bottom", t: "top" };
}

export function extent(o: Orientation, pad = 100): [[number, number], [number, number]] {
  const p = Object.values(positions(o));
  const xs = p.map((q) => q.x);
  const ys = p.map((q) => q.y);
  return [
    [Math.min(...xs) - pad, Math.min(...ys) - pad],
    [Math.max(...xs) + NODE_W + pad, Math.max(...ys) + NODE_H + pad],
  ];
}
