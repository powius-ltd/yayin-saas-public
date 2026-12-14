import { describe, expect, it } from "vitest";
import { sparkSeries } from "@/lib/content/view";
import { sparkPath } from "../Sparkline";

describe("sparkline", () => {
  it("iki noktadan az seri çizilmez", () => {
    expect(sparkPath([])).toBeNull();
    expect(sparkPath([5])).toBeNull();
  });
  it("yol soldan sağa, düz seri ortada kalmaz (yükseklik sınırında)", () => {
    expect(sparkPath([1, 3])).toBe("M0.0 33.0 L170.0 3.0");
    expect(sparkPath([2, 2])).toBe("M0.0 33.0 L170.0 33.0");
  });
  it("günlük seri tarihe göre sıralı, boş gün atlanır", () => {
    const d = (date: string, views: number | null, followerCount: number | null) => ({ date, views, followerCount, reach: null, accountsEngaged: null, totalInteractions: null, followsAndUnfollows: null, profileLinksTaps: null });
    expect(sparkSeries([d("2026-11-03", 30, null), d("2026-11-01", 10, 100), d("2026-11-02", null, 101)])).toEqual({ views: [10, 30], followers: [100, 101] });
  });
});
