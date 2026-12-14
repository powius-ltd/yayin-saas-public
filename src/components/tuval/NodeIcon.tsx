import { Banknote, Binoculars, Camera, MessageCircle, Users, type LucideIcon } from "lucide-react";
import type { NodeId } from "./model";

const ICONS: Record<NodeId, LucideIcon> = { competitors: Binoculars, content: Camera, followers: Users, request: MessageCircle, sales: Banknote };

// Kutu başlığındaki ikon (süs; adı yanında yazılı).
export function NodeIcon({ id }: { id: NodeId }) {
  const Icon = ICONS[id];
  return (
    <span className="node-ico" aria-hidden="true">
      <Icon />
    </span>
  );
}
