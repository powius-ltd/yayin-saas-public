import { describe, expect, it } from "vitest";
import { profileQuality } from "..";
import type { FieldState } from "..";

const NOW = new Date("2026-11-23T12:00:00Z");
const at = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const keys = ["product", "audience", "price", "channel", "goal"] as const;
const all = (src: "user" | "ai" | "empty", days = 1): FieldState =>
  Object.fromEntries(keys.map((k) => [k, { src, at: at(days) }]));
const q = (fieldState: FieldState, approvedCompetitors = 0, igUsername: string | null = "ben") =>
  profileQuality({ igUsername, fieldState, approvedCompetitors, now: NOW });

describe("profileQuality", () => {
  it("boş profil (yalnız hesap): düşük, 'genel'; ağırlık 15/90", () => {
    const r = q({});
    expect(r.quality).toBe(17); // 100·15/90 (ton V1'de yok, Σw=90)
    expect(r.band).toBe("generic");
    expect(r.hint?.field).toBeDefined();
  });
  it("YZ taslağı hepsi ≈ 50", () => {
    expect(q(all("ai")).quality).toBe(50);
  });
  it("hepsi onaylı + 5 rakip = 100, 'tam'", () => {
    const r = q(all("user"), 5);
    expect(r.quality).toBe(100);
    expect(r.band).toBe("full");
    expect(r.hint).toBeNull();
  });
  it("hepsi onaylı, rakipsiz: 83; ipucu = rakipler +17", () => {
    const r = q(all("user"), 0);
    expect(r.quality).toBe(83);
    expect(r.hint).toEqual({ field: "competitors", gain: 17 });
  });
  it("tazelik: 45 gün ×0,85; 100 gün ×0,7", () => {
    expect(q(all("user", 45), 5).quality).toBe(85);
    expect(q(all("user", 100), 5).quality).toBe(70);
    expect(q(all("user", 30), 5).quality).toBe(100);
  });
  it("hesap yoksa 0", () => {
    expect(q({}, 0, null).quality).toBe(0);
  });
});
