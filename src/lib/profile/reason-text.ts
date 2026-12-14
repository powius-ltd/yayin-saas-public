import { displayList } from "../scoring/tr-display";
import type { CandidateView } from "./read";

type Reason = CandidateView["reasons"][number];
type T = (key: string, values?: Record<string, string | number>) => string;

// Adaya özgü "Neden" cümlesi: puan bileşeninin somut verisi (sayı, ortak hashtag, oran). Veri yoksa genel etiket.
export function reasonText(t: T, r: Reason): string {
  const d = r.detail ?? {};
  switch (r.key) {
    case "keywords": return d.n ? t("reason.keywords", { n: d.n }) : t("reason.keywordsGeneric");
    case "hashtags":
      if (d.terms?.length) return t("reason.hashtags", { terms: displayList(d.terms) });
      return d.n ? t("reason.hashtagsN", { n: d.n }) : t("reason.hashtagsGeneric");
    case "size": return d.ratio != null ? t("reason.size", { ratio: d.ratio }) : t("reason.sizeGeneric");
    case "seeds": return d.n ? t("reason.seeds", { n: d.n }) : t("reason.seedsGeneric");
    case "activity": return d.n != null ? t("reason.activity", { n: d.n }) : t("reason.activityGeneric");
    default: return t(`reason.${r.key}`);
  }
}

export function reasonLine(t: T, reasons: Reason[]): string {
  return reasons.map((r) => reasonText(t, r)).join("; ");
}
