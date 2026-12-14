import type { ReactNode } from "react";
import { Sparkline } from "@/components/tuval/Sparkline";
import { ConnectButton } from "./ConnectButton";

type Props = { name: string; status: string; num?: string; unit?: string; icon?: ReactNode; spark?: number[]; off?: boolean };

// Kutu içeriği (Takipçi / Talep / Satış): ikon + ad, büyük sayı, tek satır, mini grafik. off: kurulmamış, "Bağla" düğmeli.
export function MapNode({ name, status, num = "–", unit, icon, spark, off }: Props) {
  return (
    <div className={`node${off ? " off" : ""}`}>
      <span className="node-top">
        {icon}
        <span className="node-name">{name}</span>
      </span>
      <span className="node-num">
        {num}
        {unit && <small className="node-unit">{unit}</small>}
      </span>
      <span className="node-status">{status}</span>
      {!off && <Sparkline values={spark} />}
      {off && <ConnectButton />}
    </div>
  );
}
