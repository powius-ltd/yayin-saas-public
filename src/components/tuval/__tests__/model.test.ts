import { describe, expect, it } from "vitest";
import type { CompetitorRow } from "@/components/competitors/types";
import type { ContentView } from "@/lib/content/view";
import { buildModel, DEMO, pickBottleneck } from "../model";

const comp = (status: CompetitorRow["status"]): CompetitorRow => ({ id: "1", username: "a", followers_count: 1, last_run_at: null, frequency: "daily", status, last_error: null, realness: null, realness_low_conf: false });
const view = (over: Partial<ContentView["connection"]> = {}, rate: number | null = null): ContentView =>
  ({ connection: { id: "c", username: "u", status: "active", last_error: null, last_run_at: "2026-01-01", ...over }, summary: { followerDelta: 5 }, rate, top: [] }) as unknown as ContentView;

describe("harita modeli", () => {
  it("bağlantı yokken her şey kurulmadı, bant bağla der", () => {
    const m = buildModel({ competitors: [], content: null });
    expect(Object.values(m.states).every((s) => s === "initial")).toBe(true);
    expect(m.band).toBe("connect");
    expect(m.edges.every((e) => e.state === "off")).toBe(true);
    expect(m.health).toBeNull();
  });
  it("Takipçi durumu içerik bağlantısından türer", () => {
    expect(buildModel({ competitors: [], content: view({ last_run_at: null }) }).states.followers).toBe("loading");
    expect(buildModel({ competitors: [], content: view({ status: "error", last_error: "unauthorized" }) }).band).toBe("error");
    const ok = buildModel({ competitors: [comp("ok")], content: view() });
    expect(ok.states.followers).toBe("success");
    expect(ok.band).toBe("connected");
  });
  it("tek bilinen oran darboğaz sayılmaz, iki oranda en düşük sayılır", () => {
    expect(pickBottleneck(new Map([["a", 0.1], ["b", null]]))).toBeNull();
    expect(pickBottleneck(new Map([["a", 0.1], ["b", 0.03]]))).toBe("b");
  });
  it("demo: akış aktif, darboğaz Takipçi → Talep", () => {
    const m = buildModel({ competitors: [], content: null, ...DEMO });
    expect(m.edges.find((e) => e.state === "bottleneck")?.id).toBe("followers-request");
    expect(m.edges.find((e) => e.id === "competitors-content")?.state).toBe("active");
  });
  it("satış: görünüm yoksa boş, varsa dolu (YAY-21)", () => {
    expect(buildModel({ competitors: [], content: null }).states.sales).toBe("initial");
    const sales = { total: 3, monthCount: 3, monthTotals: [], spark: [], last30: 3, unknownSource: 3 };
    expect(buildModel({ competitors: [], content: null, sales }).states.sales).toBe("success");
  });
});
