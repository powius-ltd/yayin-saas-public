import type { Dokum } from "../analysis/types";
import type { AiErrorCode } from "./types";

// Video betimleme girdisi: yerel ölçümün çıktısı (analysis/local.ts) + gönderi bilgisi.
export type DescribeInput = {
  bicim: "reels" | "carousel";
  video480: string | null; // reels: 480p video yolu
  kancaKareleri: string[]; // reels: 0-3 sn kareleri (JPEG)
  slaytKareleri?: string[]; // carousel: slayt görselleri sırayla
  sahneler: { bas: number; bit: number }[]; // yerel sahne sınırları; model yalnız etiketler
  aciklama: string;
  sure_sn?: number | null; // ffprobe süresi (yerel ölçüm)
  ses_var?: boolean; // videoda ses akışı var mı (yerel ölçüm)
  shortcode?: string; // fixture tohumu
  fixtureHints?: unknown; // fixture medya kaynağının model tarifi (varsa fixture bunu kullanır)
};

// sent=false: istek hiç çıkmadı (ayırma iade edilebilir). sent=true: istek çıktı (timeout/5xx/geçersiz yanıt dahil; ayırma kalır).
// dokum: kaynağın kendi ses dökümü (STT; v2), varsa modelin döktüğünün yerine geçer.
// costUsd: kaynağın kendi hesapladığı gerçek harcama (ör. ses dökümü); varsa token fiyatı yerine bu kullanılır.
export type VideoAiResult =
  | { ok: true; value: unknown; usage?: { inputTokens: number; outputTokens: number }; costUsd?: number; dokum?: Dokum | null }
  | { ok: false; code: AiErrorCode; sent: boolean; costUsd?: number };

export interface VideoAiSource {
  // Önbellek anahtarındaki model sürümü; yapılandırılmamışsa null.
  modelId(): string | null;
  describeMedia(input: DescribeInput): Promise<VideoAiResult>;
  // Model adımının ayırma tahmini ($); yoksa GEMINI_EST_USD.
  estimateUsd?(): number;
}

export type VideoAiName = "fixture" | "gemini" | "claude-local";
