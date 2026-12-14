import { join } from "node:path";
import raw from "../fixtures/media.json";
import { synthImage, synthVideo, type SynthSpec } from "./lavfi";
import type { MediaRequest, MediaResult, MediaSource } from "./types";

// Sahte medya kaynağı (MEDIA_SOURCE=fixture): ağ yok; tarif JSON'undan ffmpeg lavfi ile sentetik video/slayt üretir.
type Entry = {
  bicim: "reels" | "carousel";
  duration?: number;
  cuts?: number[];
  silence?: [number, number] | null;
  audio?: boolean;
  slayt_sayisi?: number;
  apify?: MediaResult["apify"];
  model?: unknown;
};
type File = { varsayilan_reels: Entry; varsayilan_carousel: Entry; gonderiler: Record<string, Entry> };
const data = raw as unknown as File;
const COLORS = ["red", "blue", "green", "yellow", "white", "magenta"];

export function fixtureEntry(req: MediaRequest): Entry {
  return data.gonderiler[req.shortcode] ?? (req.bicim === "carousel" ? data.varsayilan_carousel : data.varsayilan_reels);
}

export const fixtureMedia: MediaSource = {
  async fetchMedia(req: MediaRequest, tmpDir: string): Promise<MediaResult> {
    const e = fixtureEntry(req);
    const base = { durum: "tam" as const, bicim: req.bicim, coverUrl: null, apify: e.apify ?? {}, fixtureHints: e.model };
    if (req.bicim === "carousel") {
      const n = e.slayt_sayisi ?? 3;
      const imagePaths = await Promise.all(Array.from({ length: n }, (_, i) => synthImage(tmpDir, `src_${i + 1}.png`, COLORS[i % COLORS.length])));
      return { ...base, videoPath: null, imagePaths };
    }
    const spec: SynthSpec = { cuts: e.cuts ?? [], duration: e.duration ?? 8, silence: e.silence ?? undefined, audio: e.audio };
    return { ...base, videoPath: await synthVideo(tmpDir, join("src_video.mp4"), spec), imagePaths: [] };
  },
};
