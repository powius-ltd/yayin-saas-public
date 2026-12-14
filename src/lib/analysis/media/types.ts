import type { FetchHooks } from "../../competitors/types";
import type { LocalFacts } from "../types";

// Medya kaynağı girdisi: loadInput'un çıktısından yalnız gerekenler.
export type MediaRequest = { shortcode: string; bicim: "reels" | "carousel" };

// Apify meta [A]: DOĞRULANMAMIŞ alan adları media/apify.ts başında işaretli.
export type ApifyMeta = NonNullable<LocalFacts["apify"]>;

export type MediaResult = {
  durum: "tam" | "kismi"; // kismi: indirme düştü, yalnız kapak + açıklama + [A]
  bicim: "reels" | "carousel";
  videoPath: string | null;
  imagePaths: string[];
  coverUrl: string | null;
  apify: ApifyMeta;
  reason?: "download_failed" | "too_large" | "no_media" | "actor_failed";
  // fixture: modelin yerine geçecek etiketler (A4 fixture kaynağı okur)
  fixtureHints?: unknown;
};

export interface MediaSource {
  // Dosyalar tmpDir içine yazılır; silme çağıranın işi (withTmpDir). hooks.beforeRetry: ücretli aktör tekrarından önce ayırma.
  fetchMedia(req: MediaRequest, tmpDir: string, hooks?: FetchHooks): Promise<MediaResult>;
  // Yoksa (fixture) hep yapılandırılmış sayılır; false ise çağrı/ayırma yapılmadan not_configured.
  isConfigured?(): boolean;
}

export type MediaSourceName = "fixture" | "apify";
