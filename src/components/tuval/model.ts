import type { CompetitorRow } from "@/components/competitors/types";
import type { ContentView } from "@/lib/content/view";
import type { SalesView } from "@/lib/sales/view";

// Harita modeli: kutu durumları ve ok durumları bağlantı verisinden türer (saf işlev, birim testli).
export type NodeId = "competitors" | "content" | "followers" | "request" | "sales";
export type NodeState = "initial" | "loading" | "success" | "error";
export type EdgeState = "off" | "idle" | "active" | "bottleneck";
export type EdgeModel = { id: string; source: NodeId; target: NodeId; rate: number | null; state: EdgeState };
export type Band = "connect" | "fetching" | "error" | "connected";
export type MapModel = {
  states: Record<NodeId, NodeState>;
  edges: EdgeModel[];
  band: Band;
  followerDelta: number | null;
  health: number | null; // veri yoksa null: İş sağlığı gizlenir
};

const CHAIN: [NodeId, NodeId][] = [["competitors", "content"], ["content", "followers"], ["followers", "request"], ["request", "sales"]];

export function competitorsState(rows: CompetitorRow[]): NodeState {
  if (rows.length === 0) return "initial";
  if (rows.some((r) => r.status === "error")) return "error";
  if (rows.some((r) => r.status === "running" || r.status === "pending")) return "loading";
  return "success";
}

export function contentState(view: ContentView | null): NodeState {
  if (!view) return "initial";
  const c = view.connection;
  if (c.status === "error" && c.last_error) return "error";
  return c.last_run_at == null ? "loading" : "success";
}

// Oranı bilinen oklardan en düşüğü darboğaz; en az iki bilinen oran gerekir (tek oran kıyaslanamaz).
export function pickBottleneck(rates: Map<string, number | null>): string | null {
  const known = [...rates].filter((e): e is [string, number] => e[1] != null);
  if (known.length < 2) return null;
  return known.reduce((lo, e) => (e[1] < lo[1] ? e : lo))[0];
}

export function buildModel(input: { competitors: CompetitorRow[]; content: ContentView | null; sales?: SalesView | null; extraRates?: Partial<Record<string, number>>; override?: Partial<Record<NodeId, NodeState>> }): MapModel {
  const content = contentState(input.content);
  const states: Record<NodeId, NodeState> = {
    competitors: competitorsState(input.competitors),
    content,
    // Takipçi kutusu Instagram bağlantısından türer; kendi bağlantısı yok.
    followers: content,
    request: "initial",
    // Satış kutusu yüklenmiş CSV satırlarından (YAY-21); hiç satış yoksa boş.
    sales: input.sales ? "success" : "initial",
    ...input.override,
  };
  const rates = new Map<string, number | null>();
  for (const [s, t] of CHAIN) {
    const id = `${s}-${t}`;
    rates.set(id, id === "content-followers" ? input.content?.rate ?? input.extraRates?.[id] ?? null : input.extraRates?.[id] ?? null);
  }
  const bottleneck = pickBottleneck(rates);
  const edges = CHAIN.map(([source, target]): EdgeModel => {
    const id = `${source}-${target}`;
    const live = states[source] !== "initial" && states[target] !== "initial";
    const state: EdgeState = id === bottleneck ? "bottleneck" : !live ? "off" : states[source] === "loading" || states[target] === "loading" ? "active" : "idle";
    return { id, source, target, rate: rates.get(id) ?? null, state };
  });
  const band: Band = content === "initial" ? "connect" : content === "error" ? "error" : content === "loading" ? "fetching" : "connected";
  return { states, edges, band, followerDelta: input.content?.summary.followerDelta ?? null, health: null };
}

// Yalnız geliştirmede, ?demo=1: ekran görüntüsü için örnek durumlar (üretimde kapalı).
export const DEMO = {
  override: { competitors: "success", content: "loading", followers: "success", request: "success", sales: "initial" } as Partial<Record<NodeId, NodeState>>,
  extraRates: { "content-followers": 0.12, "followers-request": 0.03, "request-sales": 0.2 } as Partial<Record<string, number>>,
};
