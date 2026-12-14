import { describe, expect, it } from "vitest";
import tr from "../../../../messages/tr.json";
import { candidateScore } from "../../scoring";
import type { CandidateInput, UserSide } from "../../scoring";
import { reasonLine } from "../reason-text";

const msgs = (tr as unknown as { profile: { reason: Record<string, string> } }).profile.reason;
const t = (key: string, v: Record<string, string | number> = {}) =>
  Object.entries(v).reduce((s, [k, x]) => s.replace(`{${k}}`, String(x)), msgs[key.replace("reason.", "")]);
const u: UserSide = { username: "ben", followers: 3000, keywords: ["saglik", "yasam", "beslen"], hashtags: ["saglikliyasam"], language: "tr" };
const base: CandidateInput = { username: "a", followers: 6000, keywords: ["saglik", "yasam"], hashtags: ["saglikliyasam"], language: "tr", postsLast30: 4, lastPostAt: null, isPrivate: false, seeds: ["x"], realness: 80 };

describe("reasonLine", () => {
  it("adaya özgü somut veri", () => {
    const a = reasonLine(t, candidateScore(base, u).reasons);
    const b = reasonLine(t, candidateScore({ ...base, username: "b", followers: 12000, keywords: ["saglik"], hashtags: [], postsLast30: 9 }, u).reasons);
    expect(a).toContain("2 ortak anahtar kelime");
    expect(b).toContain("1 ortak anahtar kelime");
    expect(a).not.toBe(b);
    expect(a).toContain("takipçi sayısı seninkinin 2 katı");
  });
  it("ortak hashtag okunur Türkçe", () => {
    const r = candidateScore({ ...base, keywords: [] }, u).reasons.find((x) => x.key === "hashtags");
    expect(reasonLine(t, r ? [r] : [])).toBe("ortak hashtag: sağlıklı yaşam");
  });
  it("eski kayıtta detay yoksa genel etiket", () => {
    expect(reasonLine(t, [{ key: "keywords", value: 0.3 }, { key: "activity", value: 0.1 }])).toBe("anahtar kelimeler; düzenli paylaşıyor");
  });
});
