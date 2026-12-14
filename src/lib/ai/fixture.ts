import { foldTr } from "../scoring/text";
import { isTurkish } from "../scoring/text";
import { displayList } from "../scoring/tr-display";
import { MAX_KEYWORDS, MAX_TEXT, type AiSource, type Channel, type DraftInput, type ProductType, type ProfileDraft } from "./types";

// Deterministik, kural tabanlı sahte YZ (AI_SOURCE=fixture): hashtag sıklığı, ürün sözlüğü, link türü. Ağ yok.
const STOP = new Set(["icin", "ile", "ve", "bir", "bu", "daha", "cok", "gibi", "the", "and", "for", "with", "your", "our", "online", "danisan", "basvuru"]);

const PRODUCT_RULES: { type: ProductType; words: string[] }[] = [
  { type: "course", words: ["kurs", "egitim", "course", "ders"] },
  { type: "group_program", words: ["grup", "program", "cohort"] },
  { type: "community", words: ["topluluk", "community", "uyelik"] },
  { type: "one_on_one", words: ["bire bir", "1:1", "seans", "kocu", "kocluk", "coach"] },
  { type: "consulting", words: ["danismanlik", "consulting", "danisman"] },
];
const HEALTH = ["beslenme", "diyet", "saglik", "kilo", "fitness", "wellness", "spor", "nutrition", "health"];

function words(text: string): string[] {
  return foldTr(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));
}

export function fixtureKeywords(input: Pick<DraftInput, "bio" | "captions" | "hashtags">): string[] {
  const freq = new Map<string, number>();
  const bump = (w: string, n = 1) => freq.set(w, (freq.get(w) ?? 0) + n);
  for (const h of input.hashtags) bump(foldTr(h).replace(/[^a-z0-9]/g, ""), 2); // hashtag ağırlıklı
  for (const w of words(input.bio)) bump(w, 2);
  for (const c of input.captions) for (const w of words(c)) bump(w);
  freq.delete("");
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_KEYWORDS)
    .map(([w]) => w);
}

function channels(input: DraftInput): { primary: Channel | null; secondary: Channel | null } {
  const found: Channel[] = [];
  const url = (input.externalUrl ?? "").toLowerCase();
  const bio = foldTr(input.bio);
  if (/wa\.me|whatsapp/.test(url) || /wa\.me|whatsapp/.test(bio)) found.push("whatsapp");
  if (url.startsWith("mailto:") || /\S+@\S+\.\S+/.test(input.bio)) found.push("email");
  if (/^https?:\/\//.test(url) && !/wa\.me|whatsapp/.test(url)) found.push("site");
  if (/\bdm\b|mesaj/.test(bio)) found.push("dm");
  const uniq = [...new Set(found)];
  return { primary: uniq[0] ?? null, secondary: uniq[1] ?? null };
}

export function fixtureDraft(input: DraftInput): ProfileDraft {
  const keywords = fixtureKeywords(input);
  const hay = foldTr([input.bio, ...input.captions].join(" "));
  const rule = PRODUCT_RULES.find((r) => r.words.some((w) => hay.includes(w)));
  const ch = channels(input);
  const tr = isTurkish([input.bio, ...input.captions].join(" "));
  const language = tr == null ? null : tr ? "tr" : "en";
  const top = displayList(keywords.slice(0, 3)); // okunur Türkçe; anahtar kelimeler ASCII kalır
  const empty = input.bio.trim() === "" && input.captions.length === 0 && input.hashtags.length === 0;
  const filled = [rule, ch.primary, keywords.length > 0].filter(Boolean).length;
  return {
    productType: rule?.type ?? null,
    productText: input.bio.trim() ? input.bio.trim().slice(0, MAX_TEXT) : null,
    healthSegment: empty ? null : HEALTH.some((h) => hay.includes(h) || keywords.includes(h)),
    audienceText: top ? (language === "en" ? `People interested in ${top}` : `${top} ile ilgilenenler`).slice(0, MAX_TEXT) : null,
    keywords,
    language,
    priceBand: null,
    channelPrimary: ch.primary,
    channelSecondary: ch.secondary,
    confidence: empty ? 0 : Math.round((0.4 + filled * 0.15) * 100) / 100,
  };
}

export const fixtureAi: AiSource = {
  async draftProfile(input) {
    return { ok: true, value: fixtureDraft(input) };
  },
  async extractKeywords(input) {
    return { ok: true, value: fixtureKeywords(input) };
  },
};
