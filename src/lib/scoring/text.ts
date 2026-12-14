import { LANG_MIN_CHARS, STEM_LEN, STEM_MIN_LEN } from "./config";

const FOLD: Record<string, string> = { ı: "i", ş: "s", ğ: "g", ç: "c", ö: "o", ü: "u", â: "a", î: "i", û: "u" };

// Türkçe küçük harf ("İ"→"i", "I"→"ı"), sonra ASCII katlama.
export function foldTr(s: string): string {
  const lower = s.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
  return lower.replace(/[ıışğçöüâîû]/g, (c) => FOLD[c] ?? c).normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function jaccard<T>(a: Iterable<T>, b: Iterable<T>): number {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 && B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

// Anahtar kelimeleri katla, ≥5 harfte ilk 5 harfe (kök önek) indir.
export function stemKeywords(words: readonly string[]): string[] {
  const out = new Set<string>();
  for (const w of words) {
    for (const t of foldTr(w).split(/[^a-z0-9]+/)) {
      if (t.length < 2) continue;
      out.add(t.length >= STEM_MIN_LEN ? t.slice(0, STEM_LEN) : t);
    }
  }
  return [...out];
}

const TR_STOP = new Set(["ve", "bir", "bu", "icin", "ile", "ama", "daha", "cok", "gibi", "olarak", "da", "de", "mi", "ben", "sen", "biz", "her", "kadar", "ne", "var", "yok"]);
const EN_STOP = new Set(["the", "and", "for", "with", "you", "your", "are", "this", "that", "from", "our", "we", "to", "of", "in", "is", "on", "my", "i"]);

// true Türkçe, false Türkçe değil, null belirsiz (kısa metin ya da işaret yok).
export function isTurkish(text: string): boolean | null {
  if (text.trim().length < LANG_MIN_CHARS) return null;
  const specials = (text.match(/[ıİşŞğĞçÇöÖüÜ]/g) ?? []).length;
  let tr = specials * 2;
  let en = 0;
  for (const w of foldTr(text).split(/[^a-z]+/)) {
    if (TR_STOP.has(w)) tr++;
    if (EN_STOP.has(w)) en++;
  }
  if (tr === en) return null;
  return tr > en;
}

// Satış çağrısı (CTA) sinyali: açıklamada ALGORITMA-DERIN §2 madde 1 regex'i (ASCII katlanmış Türkçe).
// Yalnız rozet; sıralamaya girmez.
const CTA = /\bdm\b|yoruma .* yaz|linkte|biyografi|kayit|basvur|ucretsiz|fiyat|ders|program/;
export function hasCta(caption: string | null | undefined): boolean {
  return !!caption && CTA.test(foldTr(caption));
}
