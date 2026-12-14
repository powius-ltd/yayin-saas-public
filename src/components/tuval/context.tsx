"use client";

import { createContext, useContext } from "react";
import type { BoxMeta, CompetitorRow, OutlierPost } from "@/components/competitors/types";
import type { ContentView } from "@/lib/content/view";
import type { SalesView } from "@/lib/sales/view";
import type { Orientation } from "./layout";
import type { MapModel } from "./model";

export type TuvalCtx = {
  competitors: CompetitorRow[];
  outliers: OutlierPost[];
  meta: BoxMeta;
  content: ContentView | null;
  sales: SalesView | null;
  model: MapModel;
  orientation: Orientation;
  demo: boolean;
};

const Ctx = createContext<TuvalCtx | null>(null);
export const TuvalProvider = Ctx.Provider;
export function useTuvalCtx(): TuvalCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("TuvalProvider yok");
  return v;
}
