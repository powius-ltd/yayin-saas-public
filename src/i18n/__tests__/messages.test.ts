import { describe, expect, it } from "vitest";
import { messagesFor } from "../messages";

const keys = (o: Record<string, unknown>, prefix = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

describe("bölünmüş mesajlar", () => {
  it("tr ve en birleşik halde aynı anahtarlara sahip", () => {
    expect(keys(messagesFor("en")).sort()).toEqual(keys(messagesFor("tr")).sort());
  });
  it("ayrı dosyadaki ad alanları birleşik mesajlarda var", () => {
    for (const l of ["tr", "en"] as const) expect(messagesFor(l).analysis.status.done && messagesFor(l).sales.errors.failed).toBeTruthy();
  });
});
