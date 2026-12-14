import type { Kaynak } from "./schema";
import type * as S from "./schema";

type V<T extends readonly string[]> = T[number];

export type Sahne = {
  bas_sn: number; // [Y]
  bit_sn: number; // [Y]
  cekim: V<typeof S.CEKIM> | null;
  kamera: V<typeof S.KAMERA> | null;
  gecis: V<typeof S.GECIS> | null;
  efekt: V<typeof S.EFEKT>[];
  ozet: string | null; // ≤100
};

export type Slayt = {
  sira: number;
  tip: V<typeof S.SLAYT_TIP> | null;
  metin: string | null; // ≤120
  kelime: number | null;
  ozet: string | null; // ≤100
};

// Döküm (v2, [Y] ses dökümü servisi): cümle/segment düzeyi, kelime düzeyi değil. Kartta değil, post_analysis.dokum sütununda.
export type DokumSegment = { bas: number; bit: number; metin: string };
export type Dokum = { dil: string | null; kaynak: "stt" | "model"; segmentler: DokumSegment[] };

export type AnatomiBolum = { bas_sn: number; bit_sn: number; rol: V<typeof S.ANATOMI_ROL>; is: string | null };
export type Anatomi = { bolumler: AnatomiBolum[]; deger_oran: number | null; satis_oran: number | null };

export type AnalysisCard = {
  v: 1 | 2;
  prompt_v: number;
  model: string;
  durum: V<typeof S.DURUM>;
  bicim: V<typeof S.BICIM>;
  shortcode: string;
  guven: number; // 0-1, doğrulama ihlallerinden
  sure_sn: number | null;
  kirpildi: boolean;
  en_boy: string | null;
  kesme_10sn: number | null;
  kanca: {
    sure_sn: number | null; // ≤3
    gorunen: string | null;
    soylenen: string | null;
    ekran_yazisi: string | null;
    tip: V<typeof S.HOOK_TIP> | null;
    ilk_kare: V<typeof S.ILK_KARE> | null;
  };
  sahneler: Sahne[];
  ses: {
    konusan_var: boolean | null;
    ses_tipi: V<typeof S.SES_TIPI> | null;
    kel_dk: number | null;
    hece_dk?: number | null; // v2 [Y]: Türkçe hece (ünlü) sayısı / dk
    hiz: V<typeof S.HIZ> | null;
    sessizlik_oran: number | null;
    lufs: number | null;
    muzik: { var: boolean | null; tur: V<typeof S.MUZIK_TUR> | null; trend: boolean | null; audio_id: string | null };
    efektler: V<typeof S.SES_EFEKT>[];
  };
  yazi: {
    var: boolean | null;
    oran: number | null;
    stil: V<typeof S.YAZI_STIL> | null;
    konum: V<typeof S.YAZI_KONUM> | null;
    altyazi: V<typeof S.ALTYAZI> | null;
  };
  yapi: { sablon: V<typeof S.SABLON> | null; madde_sayisi: number | null; dongu: boolean | null };
  cta: { tur: V<typeof S.CTA_TUR>; sn: number | null; yer: V<typeof S.CTA_YER> | null }[];
  aciklama_cta: boolean | null;
  karusel: { slayt_sayisi: number | null; kaydir_isareti: boolean | null; slaytlar: Slayt[] } | null;
  risk: V<typeof S.RISK>[];
  kaynak: Record<string, Kaynak>;
  // v2 (isteğe bağlı: v1 kartlar okunur kalır)
  aci?: string | null; // [M] neyi bozuyor/çeviriyor + hangi duyguya dokunuyor; tek cümle
  konsept?: string | null; // [M] video ne, neyin aracı
  anatomi?: Anatomi | null; // [Y+M]
};

// Yerel ölçümden (ve Apify meta'dan) gelen gerçekler; modelin ürettiğini ezer.
export type LocalFacts = {
  bicim?: V<typeof S.BICIM>;
  shortcode?: string;
  sure_sn: number | null;
  kirpildi?: boolean;
  en_boy: string | null;
  kesme_10sn: number | null;
  sahneler: { bas: number; bit: number }[];
  sessizlik_oran: number | null;
  lufs: number | null;
  kismi?: boolean;
  aciklama?: string | null;
  apify?: { uses_original_audio?: boolean | null; audio_id?: string | null; slayt_sayisi?: number | null; aciklama_cta?: boolean | null };
  prompt_v?: number;
  model?: string;
  renk_gecisleri?: number[]; // v2 [Y]: siyah-beyaz ↔ renkli geçiş anları (sn), ffmpeg doygunluk ölçümü
  dokum?: Dokum | null; // v2: ses dökümü (STT); yoksa modelin döktüğü (Gemini) kullanılır
};

export type ValidationResult = { card: AnalysisCard; guven: number; ihlaller: string[]; dokum: Dokum | null };

export type AnalysisSource = "competitor" | "own";

export type PostMetrics = { views: number | null; reach: number | null; saves: number | null; shares: number | null };

// Genişleme noktası: own için metrics görünüm katmanında eklenir, card'a yazılmaz.
export type AnalysisView = { card: AnalysisCard; source: AnalysisSource; metrics?: PostMetrics };
