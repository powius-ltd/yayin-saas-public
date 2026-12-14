import { describe, expect, it } from "vitest";
import { candidateScore, groupOf, pickSuggestions, sizeFit } from "..";
import type { CandidateInput, UserSide } from "..";

const NOW = new Date("2026-11-23T12:00:00Z");
const u: UserSide = { username: "ben", followers: 3000, keywords: ["seram", "atoly", "kurs"], hashtags: ["seramik"], language: "tr" };
let n = 0;
const cand = (followers: number, o: Partial<CandidateInput> = {}): CandidateInput => ({
  username: `c${n++}`, followers, keywords: ["seram", "kurs"], hashtags: ["seramik"], language: "tr", postsLast30: 8,
  lastPostAt: "2026-11-20T00:00:00Z", isPrivate: false, seeds: ["related"], realness: 80, ...o,
});
const ctx = { now: NOW, self: "ben", monitored: [] as string[], rejected: [] as string[] };

describe("aday puanı", () => {
  it("grup sınırı r=5", () => {
    expect(groupOf(5)).toBe("similar");
    expect(groupOf(5.01)).toBe("target");
    expect(sizeFit(5)).toBe(1);
    expect(sizeFit(0.3)).toBe(1);
    expect(sizeFit(60)).toBeCloseTo(Math.exp(-Math.log(2) / 2));
  });
  it("bileşenler ve en büyük 2 neden", () => {
    const s = candidateScore(cand(6000, { seeds: ["a", "b"] }), u);
    expect(s.parts.seeds).toBe(1);
    expect(s.parts.language).toBe(1);
    expect(s.reasons).toHaveLength(2);
    expect(s.reasons[0].value).toBeGreaterThanOrEqual(s.reasons[1].value);
    expect(s.score).toBeGreaterThan(0.5);
    expect(candidateScore(cand(6000, { language: null }), u).parts.language).toBe(0.5);
  });
  it("5 benzer + 3 hedef", () => {
    const cs = [...Array.from({ length: 7 }, () => cand(6000)), ...Array.from({ length: 5 }, () => cand(30_000))];
    const p = pickSuggestions(cs, u, ctx);
    expect(p).toHaveLength(8);
    expect(p.filter((x) => x.group === "similar")).toHaveLength(5);
    expect(p.filter((x) => x.group === "target")).toHaveLength(3);
  });
  it("benzer eksikse hedeften dolar", () => {
    const cs = [...Array.from({ length: 2 }, () => cand(6000)), ...Array.from({ length: 8 }, () => cand(30_000))];
    const p = pickSuggestions(cs, u, ctx);
    expect(p).toHaveLength(8);
    expect(p.filter((x) => x.group === "target")).toHaveLength(6);
  });
  it("sert filtre: G_a<45, F<1000, reddedilen, izlenen, kendisi, gizli, eski", () => {
    const bad = [
      cand(6000, { realness: 44 }), cand(900), cand(6000, { username: "red" }), cand(6000, { username: "izl" }),
      cand(6000, { username: "ben" }), cand(6000, { isPrivate: true }), cand(6000, { lastPostAt: "2026-08-01T00:00:00Z" }),
    ];
    const ok = cand(6000, { username: "iyi" });
    const p = pickSuggestions([...bad, ok], u, { ...ctx, rejected: ["red"], monitored: ["izl"] });
    expect(p.map((x) => x.username)).toEqual(["iyi"]);
  });
});
