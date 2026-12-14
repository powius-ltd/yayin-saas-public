// Kaynak: https://ui.reactflow.dev/node-status-indicator (React Flow UI; xyflow, MIT: https://github.com/xyflow/xyflow/blob/main/LICENSE).
// Değişiklik: (1) çocuk her durumda aynı ağaç konumunda; eski sürüm durum değişince çocuğu yeniden bağlıyordu
// (açık panel kapanıyordu). (2) Halka/renkler tuval.css belirteçlerinden (Tailwind paleti yok). (3) Halka kalın,
// azaltılmış harekette dönmez ama görünür kalır.
import type { ReactNode } from "react";

export type NodeStatus = "loading" | "success" | "error" | "initial";

export function NodeStatusIndicator({ status = "initial", children }: { status?: NodeStatus; children: ReactNode }) {
  // Halka her zaman 0. çocuk (boş olabilir), içerik 1. çocuk: durum değişince içerik yeniden bağlanmaz.
  return (
    <div className="status-ring" data-status={status}>
      <span className="status-ring-edge" aria-hidden="true" />
      <div className="status-ring-body">{children}</div>
    </div>
  );
}
