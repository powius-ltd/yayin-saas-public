import { SABLON, HOOK_TIP, CEKIM, KAMERA, GECIS } from "../analysis/schema";
import type { DescribeInput, VideoAiSource } from "./video-types";

// Sahte video betimleme (VIDEO_AI_SOURCE=fixture): ağ yok, deterministik. Fixture tarifi varsa onu, yoksa shortcode tohumlu etiket üretir.
export const FIXTURE_MODEL = "fixture-v1";

function seed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const pick = <T,>(list: readonly T[], n: number): T => list[n % list.length];
type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => typeof x === "object" && x !== null && !Array.isArray(x);

// Tarifteki sahne etiketlerini yerel sahne sayısına uydurur (kısaysa döngü, uzunsa kırp).
function fit<T>(list: T[], n: number): T[] {
  if (list.length === 0) return [];
  return Array.from({ length: n }, (_, i) => list[i % list.length]);
}

function generated(input: DescribeInput): Rec {
  const h = seed(input.shortcode ?? "x");
  const sahneler = input.sahneler.map((_, i) => ({
    cekim: pick(CEKIM, h >> (i % 8)), kamera: pick(KAMERA, h >> ((i + 3) % 8)),
    gecis: i === 0 ? "kesme" : pick(GECIS, h >> ((i + 5) % 8)), efekt: [], ozet: `Sahne ${i + 1}`,
  }));
  const base: Rec = {
    kanca: { sure_sn: 1.5, gorunen: "Kameraya bakan kişi", soylenen: "Bunu biliyor muydun?", ekran_yazisi: null, tip: pick(HOOK_TIP, h), ilk_kare: pick(["yuz", "yazi", "ekran", "nesne", "mekan"], h >> 2) },
    ses: { konusan_var: true, ses_tipi: pick(["kadin", "erkek", "belirsiz"], h >> 4), kel_dk: 120 + (h % 60), muzik: { var: h % 2 === 0, tur: pick(["pop", "lofi", "akustik"], h >> 6) }, efektler: [] },
    yazi: { var: true, oran: 0.3, stil: pick(["kutulu_kalin", "duz"], h >> 3), konum: pick(["ust", "orta", "alt"], h >> 5), altyazi: pick(["duz", "vurgulu_kelime"], h >> 7) },
    yapi: { sablon: pick(SABLON, h >> 1), madde_sayisi: 3, dongu: false },
    cta: [{ tur: pick(["kaydet", "takip", "paylas"], h >> 9), sn: 5, yer: "soz" }],
    risk: [],
  };
  if (input.bicim === "carousel") {
    const n = input.slaytKareleri?.length ?? 3;
    base.kanca = { sure_sn: null, gorunen: null, soylenen: null, ekran_yazisi: null, tip: null, ilk_kare: null };
    base.karusel = { kaydir_isareti: h % 2 === 0, slaytlar: Array.from({ length: n }, (_, i) => ({ tip: i === 0 ? "kapak" : i === n - 1 ? "cta" : "madde", metin: `Slayt ${i + 1}`, kelime: 2, ozet: `Slayt ${i + 1} özeti` })) };
  } else base.sahneler = sahneler;
  return { ...v2(input), ...base };
}

// v2 (sahte): açı, konsept; reels'te bölümler yerel sahne sınırlarından, son bölüm cta. Tarif bu alanları verirse tarifinki geçer.
function v2(input: DescribeInput): Rec {
  const n = input.sahneler.length;
  const out: Rec = { aci: "Sahte açı: yaygın beklentiyi tersinden söylüyor.", konsept: "Sahte konsept: kısa öğüt, sonunda ürün." };
  if (input.bicim === "reels") out.anatomi = { bolumler: input.sahneler.map((s, i) => ({ bas_sn: s.bas, bit_sn: s.bit, rol: i === 0 ? "kanca" : i === n - 1 && n > 1 ? "cta" : "govde", is: `Bölüm ${i + 1}` })) };
  return out;
}

export function fixtureDescribe(input: DescribeInput): Rec {
  const hints = isRec(input.fixtureHints) ? input.fixtureHints : null;
  if (!hints) return generated(input);
  const { sahne_etiketleri, ...rest } = hints as Rec;
  const out: Rec = { ...v2(input), ...rest };
  if (input.bicim === "reels") out.sahneler = fit(Array.isArray(sahne_etiketleri) ? sahne_etiketleri : [], input.sahneler.length);
  return out;
}

export const fixtureVideoAi: VideoAiSource = {
  modelId: () => FIXTURE_MODEL,
  async describeMedia(input) {
    return { ok: true, value: fixtureDescribe(input), usage: { inputTokens: 0, outputTokens: 0 } };
  },
};
