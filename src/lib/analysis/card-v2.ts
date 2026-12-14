import {
  ACI_MAX,
  ANATOMI_SNAP_S,
  DOKUM_MAX_SEGMENTS,
  DOKUM_SEG_MAX,
  KONSEPT_MAX,
  MAX_ANATOMI,
  SAT_CUT_GUARD_S,
  SPEED_FAST_WPM,
  SPEED_SLOW_WPM,
  SPEED_TR_FAST_HPM,
  SPEED_TR_SLOW_HPM,
  SUMMARY_MAX,
  TR_HECE_PER_KELIME,
} from "./config";
import * as S from "./schema";
import type { AnalysisCard, Anatomi, AnatomiBolum, Dokum, Sahne } from "./types";
import { Ctx, isRec, round } from "./validate-ctx";

// Kart v2 alanları (KART.md): açı, konsept, anatomi, döküm, Türkçe hız, açık sayım, renk geçişi. Saf fonksiyonlar.

// Serbest metin: kırp + değer yargısı ("kahinlik yok") ve dış görünüş parçalarını at. Parça = virgül/noktalı virgül/nokta arası.
export function cleanText(c: Ctx, v: unknown, max: number, path: string): string | null {
  const t = c.text(v, max, path);
  if (t === null) return null;
  const parts = t.split(/(?<=[,;.])\s*/);
  const kept = parts.filter((p) => {
    if (S.VERDICT_RE.test(p)) return c.bad(`${path}: verdict phrase dropped`), false;
    if (S.APPEARANCE_RE.test(p)) return c.bad(`${path}: appearance phrase dropped`), false;
    return true;
  });
  if (kept.length === parts.length) return t;
  const out = kept.join(" ").replace(/[,;]\s*$/, "").trim();
  return out === "" ? null : out;
}

export const isTurkishLang = (dil: string | null | undefined) => typeof dil === "string" && /^(tr|tur|turkish)/i.test(dil);
const TR_CHARS = /[çğıöşüÇĞİÖŞÜ]/;

// Döküm: STT'den gelen (facts) önce; yoksa modelin döktüğü (Gemini). Segment zamanları artan, ≤ süre; metin kırpılır.
export function normalizeDokum(c: Ctx, fromStt: Dokum | null | undefined, raw: unknown, sure: number | null): Dokum | null {
  const src = fromStt ? { dil: fromStt.dil, kaynak: "stt" as const, list: fromStt.segmentler as unknown[] } : isRec(raw) && Array.isArray(raw.segmentler) ? { dil: typeof raw.dil === "string" ? raw.dil : null, kaynak: "model" as const, list: raw.segmentler } : null;
  if (!src) return null;
  const end = sure ?? Infinity;
  const segs: Dokum["segmentler"] = [];
  for (const s of src.list.filter(isRec).slice(0, DOKUM_MAX_SEGMENTS)) {
    const bas = typeof s.bas === "number" ? s.bas : typeof s.bas_sn === "number" ? s.bas_sn : NaN;
    const bit = typeof s.bit === "number" ? s.bit : typeof s.bit_sn === "number" ? s.bit_sn : NaN;
    const metin = typeof s.metin === "string" ? s.metin.trim().slice(0, DOKUM_SEG_MAX) : "";
    if (!Number.isFinite(bas) || !Number.isFinite(bit) || bit < bas || !metin) {
      c.bad("dokum: invalid segment dropped");
      continue;
    }
    if (segs.length && bas < segs[segs.length - 1].bas) {
      c.bad("dokum: segments not ascending, dropped");
      continue;
    }
    segs.push({ bas: round(Math.min(bas, end)), bit: round(Math.min(bit, end)), metin });
  }
  const dil = src.dil ?? (segs.some((s) => TR_CHARS.test(s.metin)) ? "tr" : null);
  return { dil, kaynak: src.kaynak, segmentler: segs };
}

const dokumText = (d: Dokum | null) => (d ? d.segmentler.map((s) => s.metin).join(" ") : "");
const wordCount = (t: string) => (t.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []).length;
// Türkçe hece = ünlü sayısı (Türkçede her hecede tam bir ünlü vardır).
export const syllables = (t: string) => (t.match(/[aeıioöuüâîûAEIİOÖUÜÂÎÛ]/g) ?? []).length;

// Hız: dökümden kelime/dk ve (Türkçede) hece/dk, payda video süresi [Y]. Döküm yoksa modelin kel_dk'sı (Türkçede ×2,7 hece tahmini).
export function speedOf(dokum: Dokum | null, sure: number | null, modelKelDk: number | null): { kel_dk: number | null; hece_dk: number | null; hiz: AnalysisCard["ses"]["hiz"] } {
  const tr = isTurkishLang(dokum?.dil);
  const text = dokumText(dokum);
  const min = sure && sure > 0 ? sure / 60 : null;
  const kel = text && min ? round(wordCount(text) / min, 0) : modelKelDk;
  const hece = tr ? (text && min ? round(syllables(text) / min, 0) : kel === null ? null : round(kel * TR_HECE_PER_KELIME, 0)) : null;
  let hiz: AnalysisCard["ses"]["hiz"] = null;
  if (hece !== null) hiz = hece < SPEED_TR_SLOW_HPM ? "yavas" : hece > SPEED_TR_FAST_HPM ? "hizli" : "orta";
  else if (kel !== null) hiz = kel < SPEED_SLOW_WPM ? "yavas" : kel > SPEED_FAST_WPM ? "hizli" : "orta";
  return { kel_dk: kel, hece_dk: hece, hiz };
}

// Açık sayım/numaralandırma: "üç şey", "5 adım", "birincisi", "ilk olarak … ikinci", "1." / "first … second".
const SAYI = "(iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|\\d{1,2})";
// Kök (ünsüz yumuşaması ve ek için \\p{L}* ile): alışkanlık → alışkanlığı, ipucu → ipuçları.
const NESNE = "(şey|madde|adım|yol|kural|neden|sebep|ipu|hata|ders|alışkanl|soru|cümle|öğüt|tavsiye|thing|step|tip|way|rule|reason|mistake)";
const COUNT_RE = new RegExp(`(?<!\\p{L})${SAYI}\\s+(tane\\s+)?${NESNE}\\p{L}*`, "iu");
const ORDINAL_RE = /(?<!\p{L})(birinci(si)?|ikinci(si)?|üçüncü(sü)?|dördüncü(sü)?|beşinci(si)?|first(ly)?|second(ly)?|third(ly)?)(?!\p{L})/giu;
const NUMBERED_RE = /(^|\s)(\d{1,2})[.)]\s+\p{L}/gu;

export function hasExplicitCount(dokum: Dokum | null): boolean {
  const t = dokumText(dokum).toLocaleLowerCase("tr"); // "İkincisi" → "ikincisi"
  if (!t) return false;
  if (COUNT_RE.test(t)) return true;
  if (new Set([...t.matchAll(ORDINAL_RE)].map((m) => m[1].toLowerCase().slice(0, 4))).size >= 2) return true;
  return [...t.matchAll(NUMBERED_RE)].length >= 2;
}

// Satış kuralı (tek yer) [Y]: rolü cta olan bölüm tamamen satış; diğer bölümlerde yalnız ürün gösterimi sahnesiyle (cekim "urun" ya da
// zamanı bilinen urun_gosterimi CTA'sını içeren sahne) KESİŞİM süresi satış. kanit, kapanis, govde vb. kalan süre değerdir.
export function satisSure(b: AnatomiBolum, sahneler: Pick<Sahne, "bas_sn" | "bit_sn" | "cekim">[], cta: AnalysisCard["cta"]): number {
  if (S.SATIS_ROL.includes(b.rol)) return b.bit_sn - b.bas_sn;
  const urunSn = cta.filter((e) => e.tur === "urun_gosterimi" && e.sn !== null).map((e) => e.sn as number);
  return sahneler
    .filter((s) => s.cekim === "urun" || urunSn.some((t) => t >= s.bas_sn && t < s.bit_sn))
    .reduce((a, s) => a + Math.max(0, Math.min(b.bit_sn, s.bit_sn) - Math.max(b.bas_sn, s.bas_sn)), 0);
}

// Anatomi: model bölümleri + rol; sınırlar en yakın yerel sınıra (sahne kesmesi, döküm segment başı/sonu) oturtulur [Y+M].
// Oranlar [Y]: satış = satisSure toplamı / video süresi; değer = diğer rollerin süresi / video süresi (kapsanmayan süre ikisine de girmez).
export function anatomiOf(c: Ctx, raw: unknown, sure: number | null, sahneler: Pick<Sahne, "bas_sn" | "bit_sn" | "cekim">[], dokum: Dokum | null, cta: AnalysisCard["cta"] = []): Anatomi | null {
  const list = (isRec(raw) && Array.isArray(raw.bolumler) ? raw.bolumler : Array.isArray(raw) ? raw : null)?.filter(isRec);
  if (!list || list.length === 0 || !sure) return null;
  const edges = [...new Set([0, sure, ...sahneler.flatMap((s) => [s.bas_sn, s.bit_sn]), ...(dokum?.segmentler ?? []).flatMap((s) => [s.bas, s.bit])])].sort((a, b) => a - b);
  const snap = (t: number) => {
    const near = edges.reduce((best, e) => (Math.abs(e - t) < Math.abs(best - t) ? e : best), edges[0]);
    return Math.abs(near - t) <= ANATOMI_SNAP_S ? near : t;
  };
  const out: AnatomiBolum[] = [];
  for (const b of list.slice(0, MAX_ANATOMI)) {
    const rol = c.enumOf(b.rol, S.ANATOMI_ROL, "anatomi.rol", null);
    let bas = c.num(b.bas_sn, "anatomi.bas_sn", 0, sure);
    let bit = c.num(b.bit_sn, "anatomi.bit_sn", 0, sure);
    if (!rol || bas === null || bit === null) {
      c.bad("anatomi: section dropped");
      continue;
    }
    bas = round(snap(bas));
    bit = round(snap(bit));
    const prev = out.at(-1);
    if (prev && bas < prev.bit_sn) {
      c.bad("anatomi: overlap, start moved");
      bas = prev.bit_sn;
    }
    if (bit <= bas) {
      c.bad("anatomi: empty section dropped");
      continue;
    }
    out.push({ bas_sn: bas, bit_sn: bit, rol, is: cleanText(c, b.is, SUMMARY_MAX, "anatomi.is") });
  }
  if (out.length === 0) return null;
  const toplam = out.reduce((a, b) => a + (b.bit_sn - b.bas_sn), 0);
  const satis = out.reduce((a, b) => a + satisSure(b, sahneler, cta), 0);
  const deger = toplam - satis;
  return { bolumler: out, deger_oran: round(deger / sure, 2), satis_oran: round(satis / sure, 2) };
}

// Renk geçişi [Y]: geçiş anını içeren sahneye efekt "renk_gecisi" eklenir (model bu değeri yazamaz).
// Sahne kesmesine SAT_CUT_GUARD_S'den yakın geçiş kesmenin kendisidir: atılır.
export function markColorShifts(sahneler: Sahne[], times: number[] | undefined): void {
  const cuts = sahneler.slice(1).map((s) => s.bas_sn);
  for (const t of times ?? []) {
    if (cuts.some((c) => Math.abs(c - t) <= SAT_CUT_GUARD_S)) continue;
    const s = sahneler.find((x) => t >= x.bas_sn && t < x.bit_sn) ?? sahneler.at(-1);
    if (s && !s.efekt.includes("renk_gecisi")) s.efekt.push("renk_gecisi");
  }
}

export const aciOf = (c: Ctx, v: unknown) => cleanText(c, v, ACI_MAX, "aci");
export const konseptOf = (c: Ctx, v: unknown) => cleanText(c, v, KONSEPT_MAX, "konsept");
