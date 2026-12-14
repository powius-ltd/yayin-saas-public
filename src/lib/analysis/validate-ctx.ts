// Doğrulama yardımcıları (v1 + v2 ortak): ihlal sayacı ve tip koruyucuları.
export type Rec = Record<string, unknown>;
export const isRec = (x: unknown): x is Rec => typeof x === "object" && x !== null && !Array.isArray(x);
export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// Ihlal sayacı: her ihlal guven'i düşürür.
export class Ctx {
  ihlaller: string[] = [];
  bad(msg: string) {
    this.ihlaller.push(msg);
  }

  // Sözlük alanı: yok/null → null (ihlal değil); sözlük dışı → "diger" (ya da null) + ihlal.
  enumOf<T extends string>(v: unknown, list: readonly T[], path: string, fallback: T | null = null): T | null {
    if (v === undefined || v === null) return null;
    if (typeof v === "string" && (list as readonly string[]).includes(v)) return v as T;
    this.bad(`${path}: out-of-dictionary value`);
    return (fallback ?? ((list as readonly string[]).includes("diger") ? ("diger" as T) : null)) as T | null;
  }

  text(v: unknown, max: number, path: string): string | null {
    if (typeof v !== "string") return null;
    const t = v.trim();
    if (t.length <= max) return t === "" ? null : t;
    this.bad(`${path}: trimmed to ${max}`);
    return t.slice(0, max);
  }

  num(v: unknown, path: string, lo = 0, hi = Infinity): number | null {
    if (v === undefined || v === null) return null;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      this.bad(`${path}: not a number`);
      return null;
    }
    if (v < lo || v > hi) {
      this.bad(`${path}: out of range`);
      return Math.min(hi, Math.max(lo, v));
    }
    return v;
  }

  bool(v: unknown): boolean | null {
    return typeof v === "boolean" ? v : null;
  }

  enumArr<T extends string>(v: unknown, list: readonly T[], path: string): T[] {
    if (!Array.isArray(v)) return [];
    const out: T[] = [];
    for (const e of v) {
      const r = this.enumOf(e, list, path, null);
      if (r && !out.includes(r)) out.push(r);
    }
    return out;
  }
}
