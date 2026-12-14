import { describe, expect, it } from "vitest";
import { buildSalesView, salesWindowStart } from "../view";

const now = new Date("2026-12-07T21:30:00Z"); // İstanbul 8 Aralık 00:30

describe("buildSalesView", () => {
  it("bu ay İstanbul gününe göre; para birimleri ayrı; 30 günlük çizgi", () => {
    const v = buildSalesView(9, [
      { gun: "2026-11-20", para_birimi: "USD", adet: "3", toplam: "90.00" },
      { gun: "2026-12-01", para_birimi: "USD", adet: "1", toplam: "49.00" },
      { gun: "2026-12-08", para_birimi: "TRY", adet: "2", toplam: "2500.50" },
      { gun: "2026-12-08", para_birimi: "USD", adet: "2", toplam: "100" },
    ], now);
    expect(v.monthCount).toBe(5);
    expect(v.monthTotals).toEqual([{ currency: "USD", count: 3, total: 149 }, { currency: "TRY", count: 2, total: 2500.5 }]);
    expect(v.spark).toHaveLength(30);
    expect(v.spark.at(-1)).toBe(4);
    expect(v.last30).toBe(8);
    expect(v.unknownSource).toBe(9);
  });
  it("pencere: ay başı ile 29 gün öncesinin erkeni, İstanbul gece yarısı", () => {
    expect(salesWindowStart(now)).toBe("2026-11-08T21:00:00.000Z");
    expect(salesWindowStart(new Date("2026-12-31T12:00:00Z"))).toBe("2026-11-30T21:00:00.000Z");
  });
});
