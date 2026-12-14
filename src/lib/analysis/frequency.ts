import type { AnalysisCard } from "./types";

// "Tutanlarda ne var": SAYIM. Kart kümesinde hangi öğe kaç kartta geçiyor; neden-sonuç, tahmin, puan yok.
// Kaynak (rakip/kendi) bilgisi almaz: girdi yalnız kart listesidir. n = o biçimdeki TAM kartlar (kısmi kart gözlem içermez, paydaya girmez).
export const MIN_K = 2;
export const MAX_ROWS = 10;
export const LOW_SAMPLE_N = 5;

export type PatternRow = {
  oge: string; // sabit anahtar (arayüz metni messages'ta)
  deger: string; // sözlük değeri
  k: number; // öğenin geçtiği kart sayısı
  n: number; // kümedeki kart sayısı
  ort?: number; // yalnız sayısal öğede: kanca_tip → kanca sn, yapi_sablon → madde sayısı, cta_tur → CTA sn (1 ondalık)
  azOrnek: boolean; // n < 5
  saglikNotu: boolean; // health segmentinde risk satırı: "sağlık hesaplarında kullanılamaz" notu gösterilir
  shortcodes: string[];
};

type Item = { oge: string; deger: string; sayi?: number | null };

// Bir kartın öğeleri; her (oge, deger) kart başına bir kez sayılır.
function itemsOf(c: AnalysisCard): Item[] {
  const out: Item[] = [];
  const add = (oge: string, deger: string | null | undefined, sayi?: number | null) => {
    if (deger) out.push({ oge, deger, sayi });
  };
  add("kanca_tip", c.kanca.tip, c.kanca.sure_sn);
  add("ilk_kare", c.kanca.ilk_kare);
  add("yapi_sablon", c.yapi.sablon, c.yapi.madde_sayisi);
  for (const e of c.cta) add("cta_tur", e.tur, e.sn);
  add("yazi_stil", c.yazi.var ? c.yazi.stil : null);
  add("altyazi", c.yazi.altyazi && c.yazi.altyazi !== "yok" ? c.yazi.altyazi : null);
  add("muzik_tur", c.ses.muzik.var ? c.ses.muzik.tur : null);
  add("ses_tipi", c.ses.ses_tipi && c.ses.ses_tipi !== "yok" && c.ses.ses_tipi !== "belirsiz" ? c.ses.ses_tipi : null);
  add("ses_hiz", c.ses.hiz);
  add("kaydir_isareti", c.karusel?.kaydir_isareti ? "var" : null);
  add("yapi_dongu", c.yapi.dongu ? "var" : null);
  for (const r of c.risk) add("risk", r);
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function patternTable(cards: AnalysisCard[], opts: { bicim: "reels" | "carousel"; health?: boolean }): PatternRow[] {
  const set = cards.filter((c) => c.bicim === opts.bicim && c.durum === "tam");
  const n = set.length;
  const acc = new Map<string, { oge: string; deger: string; shortcodes: string[]; sayilar: number[] }>();
  for (const c of set) {
    const seen = new Set<string>();
    for (const it of itemsOf(c)) {
      const key = `${it.oge}\u0000${it.deger}`;
      const row = acc.get(key) ?? { oge: it.oge, deger: it.deger, shortcodes: [], sayilar: [] };
      if (!seen.has(key)) {
        // kart başına bir kez: kart sayısı ve (varsa) ilk sayısal değer
        seen.add(key);
        row.shortcodes.push(c.shortcode);
        if (typeof it.sayi === "number" && Number.isFinite(it.sayi)) row.sayilar.push(it.sayi);
      }
      acc.set(key, row);
    }
  }
  const rows: PatternRow[] = [...acc.values()]
    .filter((r) => r.shortcodes.length >= MIN_K)
    .map((r) => {
      const risk = r.oge === "risk";
      return {
        oge: r.oge, deger: r.deger, k: r.shortcodes.length, n,
        ...(r.sayilar.length ? { ort: round1(r.sayilar.reduce((a, b) => a + b, 0) / r.sayilar.length) } : {}),
        azOrnek: n < LOW_SAMPLE_N, saglikNotu: Boolean(opts.health) && risk, shortcodes: r.shortcodes,
      };
    });
  const rank = (r: PatternRow) => (r.saglikNotu ? 1 : 0); // sağlıkta risk satırları en alta
  rows.sort((a, b) => rank(a) - rank(b) || b.k - a.k || a.oge.localeCompare(b.oge) || a.deger.localeCompare(b.deger));
  return rows.slice(0, MAX_ROWS);
}
