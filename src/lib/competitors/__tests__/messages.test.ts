import { describe, expect, it } from "vitest";
import en from "../../../../messages/en.json";
import tr from "../../../../messages/tr.json";
import type { FetchErrorCode } from "../types";

const keys = (o: Record<string, unknown>, prefix = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

describe("mesajlar", () => {
  it("tr ve en aynı anahtarlara sahip", () => {
    expect(keys(en).sort()).toEqual(keys(tr).sort());
  });
  it("her hata kodunun iki dilde mesajı var", () => {
    const codes: (FetchErrorCode | "invalid" | "limit" | "exists" | "auth")[] = [
      "not_business", "not_public", "rate_limited", "timeout", "busy", "failed", "invalid", "limit", "exists", "auth",
    ];
    for (const c of codes) {
      expect(tr.competitors.errors[c]).toBeTruthy();
      expect(en.competitors.errors[c]).toBeTruthy();
    }
  });
});
