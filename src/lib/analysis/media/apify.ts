import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { postActor } from "../../competitors/apify";
import type { FetchHooks } from "../../competitors/types";
import { DOWNLOAD_TIMEOUT_MS, MAX_DOWNLOAD_BYTES } from "../config";
import type { ApifyMeta, MediaRequest, MediaResult, MediaSource } from "./types";

// Gerçek Apify tek gönderi medyası (MEDIA_SOURCE=apify). Canlı 2026-11-30 (CANLI-DENEME-1): aktör + girdi + `videoUrl` 3/3 çalıştı,
// CDN scontent-*.cdninstagram.com (izin listesine uyar), indirme 3/3. Aşağıdaki diğer alanlar hâlâ doğrulanmadı.
// DOĞRULANMAMIŞ (AK görevi): aktör adı `apify~instagram-post-scraper` ve girdisi `{username:[postUrl], resultsLimit:1}`;
// çıktı alanları `videoUrl`, `displayUrl`, `childPosts[].{displayUrl,videoUrl}`, `musicInfo.{audio_id,uses_original_audio}`;
// videoUrl'in kısa ömürlü olduğu varsayımı (hemen indirilir); indirme başarı oranı.
export const POST_ACTOR = "https://api.apify.com/v2/acts/apify~instagram-post-scraper/run-sync-get-dataset-items";
const RETRY = new Set([408, 429, 500, 502, 503, 504]);

export const postRequest = (shortcode: string) => ({
  url: `${POST_ACTOR}?timeout=120`,
  body: { username: [`https://www.instagram.com/p/${shortcode}/`], resultsLimit: 1 },
});

type Item = {
  videoUrl?: string | null;
  displayUrl?: string | null;
  childPosts?: { displayUrl?: string | null; videoUrl?: string | null }[];
  musicInfo?: { audio_id?: string | null; uses_original_audio?: boolean | null } | null;
};

export type DownloadResult = { ok: true; bytes: number } | { ok: false; reason: "too_large" | "download_failed" };
export type DownloadKind = "video" | "image";

// SSRF koruması: yalnız https + Instagram CDN alan adları (cdninstagram.com, fbcdn.net ve alt alanları). Port/kimlik bilgisi yok.
const CDN_HOST = /^(?:[a-z0-9-]+\.)+(?:cdninstagram\.com|fbcdn\.net)$/i;
const MAX_REDIRECTS = 3;
export function allowedMediaUrl(u: string): URL | null {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return null;
  }
  return url.protocol === "https:" && !url.port && !url.username && !url.password && CDN_HOST.test(url.hostname) ? url : null;
}

// İlk baytlar (magic): video mp4/mov ("ftyp" 4-8. bayt), görsel JPEG/PNG/WebP. Uzantıya/Content-Type'a güvenilmez.
export function looksLike(kind: DownloadKind, b: Uint8Array): boolean {
  const at = (i: number, s: string) => s.split("").every((ch, j) => b[i + j] === ch.charCodeAt(0));
  if (kind === "video") return b.length >= 12 && at(4, "ftyp");
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b[0] === 0x89 && at(1, "PNG");
  const webp = at(0, "RIFF") && at(8, "WEBP");
  return b.length >= 12 && (jpeg || png || webp);
}

// Her adım (yönlendirmeler dahil) alan adı izin listesinden geçer: redirect "manual", hedef yeniden doğrulanır.
async function fetchAllowed(first: string): Promise<Response | null> {
  let url = allowedMediaUrl(first);
  for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), cache: "no-store", redirect: "manual" });
    if (res.status < 300 || res.status >= 400) return res;
    const loc = res.headers.get("location");
    await res.body?.cancel().catch(() => undefined);
    url = loc ? allowedMediaUrl(new URL(loc, url).toString()) : null;
  }
  return null;
}

// Akışı sayarak indirir: >60 MB ise keser. Zaman aşımı 60 sn, ağ/408/429/5xx'te bir yeniden deneme.
export async function download(url: string, dest: string, kind: DownloadKind = "video"): Promise<DownloadResult> {
  if (!allowedMediaUrl(url)) return { ok: false, reason: "download_failed" };
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response | null;
    try {
      res = await fetchAllowed(url);
    } catch {
      continue;
    }
    if (!res) return { ok: false, reason: "download_failed" }; // izin dışı yönlendirme
    if (RETRY.has(res.status)) continue;
    if (!res.ok || !res.body) return { ok: false, reason: "download_failed" };
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_DOWNLOAD_BYTES) {
      await res.body.cancel().catch(() => undefined);
      return { ok: false, reason: "too_large" };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_DOWNLOAD_BYTES) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, reason: "too_large" };
        }
        chunks.push(value);
      }
    } catch {
      continue;
    }
    const buf = Buffer.concat(chunks);
    if (!looksLike(kind, buf)) return { ok: false, reason: "download_failed" }; // beklenen medya türü değil: ffmpeg'e verilmez
    await writeFile(dest, buf);
    return { ok: true, bytes: total };
  }
  return { ok: false, reason: "download_failed" };
}

function metaOf(item: Item): ApifyMeta {
  const m = item.musicInfo;
  return { uses_original_audio: m?.uses_original_audio ?? null, audio_id: m?.audio_id ?? null };
}

function token(): string | null {
  return process.env.APIFY_TOKEN || null;
}

export const apifyMedia: MediaSource = {
  isConfigured: () => token() !== null,
  async fetchMedia(req: MediaRequest, tmpDir: string, hooks?: FetchHooks): Promise<MediaResult> {
    const partial = (reason: NonNullable<MediaResult["reason"]>, apify: ApifyMeta = {}, coverUrl: string | null = null): MediaResult => ({
      durum: "kismi", bicim: req.bicim, videoPath: null, imagePaths: [], coverUrl, apify, reason,
    });
    const t = token();
    if (!t) return partial("actor_failed");
    let item: Item;
    try {
      const { url, body } = postRequest(req.shortcode);
      const out = await postActor(url, body, t, hooks?.beforeRetry); // tekrar yalnız ayırma alınırsa
      const first = Array.isArray(out) ? (out[0] as Item | undefined) : undefined;
      if (!first) return partial("no_media");
      item = first;
    } catch {
      return partial("actor_failed");
    }
    const apify = metaOf(item);
    const cover = item.displayUrl ?? null;

    if (req.bicim === "carousel") {
      const slides = (item.childPosts ?? []).map((c) => c.displayUrl).filter((u): u is string => typeof u === "string");
      if (slides.length === 0) return partial("no_media", { ...apify }, cover);
      const imagePaths: string[] = [];
      for (const [i, u] of slides.entries()) {
        const dest = join(tmpDir, `slayt_src_${i + 1}.jpg`);
        const r = await download(u, dest, "image");
        if (!r.ok) return partial(r.reason, { ...apify, slayt_sayisi: slides.length }, cover);
        imagePaths.push(dest);
      }
      return { durum: "tam", bicim: "carousel", videoPath: null, imagePaths, coverUrl: cover, apify: { ...apify, slayt_sayisi: slides.length } };
    }

    if (!item.videoUrl) return partial("no_media", apify, cover);
    const dest = join(tmpDir, "src_video.mp4");
    const r = await download(item.videoUrl, dest);
    if (!r.ok) return partial(r.reason, apify, cover);
    return { durum: "tam", bicim: "reels", videoPath: dest, imagePaths: [], coverUrl: cover, apify };
  },
};
