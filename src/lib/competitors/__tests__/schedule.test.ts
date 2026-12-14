import { describe, expect, it } from "vitest";
import { MAX_ATTEMPTS, nextRunAfterFailure, nextRunAfterSuccess } from "../schedule";
import { withTimeout } from "../service";

const now = new Date("2026-11-16T10:00:00Z");
const min = 60_000;

describe("zamanlama", () => {
  it("başarıdan sonra sıklık kadar ileri", () => {
    expect(nextRunAfterSuccess("daily", now).toISOString()).toBe("2026-11-17T10:00:00.000Z");
    expect(nextRunAfterSuccess("weekly", now).toISOString()).toBe("2026-11-23T10:00:00.000Z");
    expect(nextRunAfterSuccess("monthly", now).toISOString()).toBe("2026-12-16T10:00:00.000Z");
  });
  it("hata sonrası 15 dk, 60 dk; 3. hatada vazgeç ve normal sıklığa dön", () => {
    expect(nextRunAfterFailure("weekly", 1, now)).toEqual({ next: new Date(now.getTime() + 15 * min), gaveUp: false });
    expect(nextRunAfterFailure("weekly", 2, now)).toEqual({ next: new Date(now.getTime() + 60 * min), gaveUp: false });
    const last = nextRunAfterFailure("weekly", MAX_ATTEMPTS, now);
    expect(last.gaveUp).toBe(true);
    expect(last.next).toEqual(nextRunAfterSuccess("weekly", now));
  });
});

describe("zaman aşımı", () => {
  it("süre dolmadan biten iş sonucu verir", async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
  });
  it("süre dolunca timeout hatası", async () => {
    await expect(withTimeout(new Promise(() => {}), 20)).rejects.toMatchObject({ code: "timeout" });
  });
  it("işin kendi hatası aynen geçer", async () => {
    await expect(withTimeout(Promise.reject(new Error("x")), 50)).rejects.toThrow("x");
  });
});

describe("bilinmeyen sıklık", () => {
  it("'auto' ya da bilinmeyen sıklık haftalığa düşer, geçerli tarih verir", () => {
    for (const f of ["auto", "bilinmeyen"]) {
      expect(nextRunAfterSuccess(f, now).toISOString()).toBe("2026-11-23T10:00:00.000Z");
      expect(() => nextRunAfterFailure(f, MAX_ATTEMPTS, now).next.toISOString()).not.toThrow();
    }
  });
});

describe("auto sıklık", () => {
  const at = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  it("son gönderi ≤7 gün → 7, 8-30 → 14, >30 → 30, bilinmiyor → 7 gün", () => {
    const d = (last: string | null) => (nextRunAfterSuccess("auto", now, last).getTime() - now.getTime()) / 86_400_000;
    expect(d(at(2))).toBe(7);
    expect(d(at(7))).toBe(7);
    expect(d(at(8))).toBe(14);
    expect(d(at(30))).toBe(14);
    expect(d(at(31))).toBe(30);
    expect(d(null)).toBe(7);
  });
});
