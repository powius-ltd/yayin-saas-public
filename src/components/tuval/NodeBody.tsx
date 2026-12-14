"use client";

import { useFormatter, useTranslations } from "next-intl";
import { CompetitorsBox } from "@/components/competitors/CompetitorsBox";
import { ContentBox } from "@/components/content/ContentBox";
import { MapNode } from "@/components/MapNode";
import { SalesBox } from "@/components/sales/SalesBox";
import { useTuvalCtx } from "./context";
import type { NodeId, NodeState } from "./model";
import { NodeIcon } from "./NodeIcon";

// Yalnız ?demo=1 (örnek veri rozetiyle): mini grafik eğilimleri.
const DEMO_SPARK: Record<NodeId, number[]> = {
  competitors: [3, 4, 4, 5, 4, 6, 7, 6, 8, 9, 8, 10],
  content: [5, 6, 5, 7, 8, 7, 9, 8, 10, 9, 11, 12],
  followers: [7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 13],
  request: [4, 3, 4, 3, 2, 3, 2, 2, 3, 2, 2, 2],
  sales: [],
};

// Kutu içeriği: mevcut kutu bileşenleri (paneller PanelPortal ile body'ye çıkar).
export function NodeBody({ id, state }: { id: NodeId; state: NodeState }) {
  const t = useTranslations("map");
  const format = useFormatter();
  const { competitors, outliers, meta, content, sales, model, demo } = useTuvalCtx();

  if (demo) {
    const sample: Record<NodeId, [string, string]> = {
      competitors: ["3", "3 rakip · 2 öne çıkan gönderi"],
      content: ["48K", "14 Reels · 3 öne çıkan"],
      followers: ["+310", t("followersStatus.success")],
      request: ["94", t("nodes.request.status")],
      sales: ["–", t("nodes.sales.status")],
    };
    const name = id === "competitors" ? t("nodes.competitors.name") : t(`nodes.${id}.name`);
    return <MapNode name={name} num={sample[id][0]} status={sample[id][1]} icon={<NodeIcon id={id} />} spark={DEMO_SPARK[id]} />;
  }
  if (id === "competitors") return <CompetitorsBox competitors={competitors} outliers={outliers} meta={meta} />;
  if (id === "content") return <ContentBox view={content} />;
  if (id === "sales") return <SalesBox view={sales} />;
  if (id === "followers") {
    const num = state === "success" && model.followerDelta != null ? `${model.followerDelta > 0 ? "+" : ""}${format.number(model.followerDelta)}` : "–";
    const status = state === "initial" ? t("nodes.followers.status") : t(`followersStatus.${state}`);
    const spark = state === "success" ? content?.spark?.followers : undefined;
    return <MapNode name={t("nodes.followers.name")} num={num} status={status} icon={<NodeIcon id="followers" />} spark={spark} />;
  }
  return <MapNode name={t(`nodes.${id}.name`)} status={t(`nodes.${id}.status`)} icon={<NodeIcon id={id} />} off />;
}
