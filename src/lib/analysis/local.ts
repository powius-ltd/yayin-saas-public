import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { MAX_ANALYZED_SECONDS, SCENE_THRESHOLD, SILENCE_DB, SILENCE_MIN_S } from "./config";
import { measureColorShifts } from "./color";
import { FFMPEG, FFPROBE, MediaError, run } from "./ffmpeg";

export type LocalMeasure = {
  sure_sn: number;
  kirpildi: boolean;
  en_boy: string;
  ses_var: boolean;
  sahneler: { bas: number; bit: number }[];
  kesme_10sn: number;
  konusma_sn: number | null;
  sessizlik_oran: number | null;
  lufs: number | null;
  renk_gecisleri: number[]; // v2 [Y]: siyah-beyaz ↔ renkli geçiş anları
  kancaKareleri: string[]; // 0-3 sn, 4 kare/sn
  video480: string;
};

export type ImageMeasure = { slayt_sayisi: number; en_boy: string | null; kareler: string[] };

type ProbeStream = { codec_type?: string; width?: number; height?: number; duration?: string };

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export function aspectOf(w: number, h: number): string {
  const r = w / h;
  for (const [name, v] of [["9:16", 9 / 16], ["16:9", 16 / 9], ["1:1", 1], ["4:5", 4 / 5]] as const) {
    if (Math.abs(r - v) / v < 0.02) return name;
  }
  const g = gcd(w, h);
  return `${w / g}:${h / g}`;
}

// ffmpeg/ffprobe girdisi: yalnız yerel dosya protokolü (ağ/concat/subfile yok) ve zorunlu demuxer (mov = mp4/mov, image2 = tek görsel).
// Böylece indirilen dosya içeriği başka kaynaklara (HLS/URL listesi) yönlendirme yapamaz (SSRF/LFI).
const input = (path: string, fmt: "mov" | "image2" = "mov") => ["-protocol_whitelist", "file", "-f", fmt, "-i", path];

async function probe(path: string, fmt: "mov" | "image2" = "mov") {
  let out: string;
  try {
    out = (await run(FFPROBE, ["-v", "error", "-protocol_whitelist", "file", "-f", fmt, "-print_format", "json", "-show_format", "-show_streams", "-i", path], 30_000)).stdout;
  } catch (e) {
    if (e instanceof MediaError && e.code === "failed") throw new MediaError("invalid_media", "File is not a readable media file");
    throw e;
  }
  const j = JSON.parse(out) as { streams?: ProbeStream[]; format?: { duration?: string } };
  const streams = j.streams ?? [];
  return { video: streams.find((s) => s.codec_type === "video"), audio: streams.find((s) => s.codec_type === "audio"), duration: Number(j.format?.duration) };
}

export function parseScenes(stderr: string): number[] {
  return [...stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.05);
}

export function parseSilences(stderr: string): number {
  return [...stderr.matchAll(/silence_duration:\s*([\d.]+)/g)].reduce((a, m) => a + Number(m[1]), 0);
}

export function parseLufs(stderr: string): number | null {
  const m = stderr.match(/Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+|-inf)\s*LUFS/);
  if (!m || m[1] === "-inf") return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? round(v, 1) : null;
}

export async function measureLocal(path: string, tmpDir: string): Promise<LocalMeasure> {
  const p = await probe(path);
  if (!p.video || !p.video.width || !p.video.height || !Number.isFinite(p.duration) || p.duration <= 0) {
    throw new MediaError("invalid_media", "File has no readable video stream");
  }
  const kirpildi = p.duration > MAX_ANALYZED_SECONDS;
  const sure = round(Math.min(p.duration, MAX_ANALYZED_SECONDS));
  const video480 = join(tmpDir, "video480.mp4");
  const cap = ["-t", String(MAX_ANALYZED_SECONDS)];

  await run(FFMPEG, ["-v", "error", "-y", ...input(path), ...cap, "-vf", "scale=-2:480", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", ...(p.audio ? ["-c:a", "aac", "-b:a", "64k"] : ["-an"]), video480]);

  const scene = await run(FFMPEG, ["-hide_banner", ...input(video480), "-vf", `select='gt(scene,${SCENE_THRESHOLD})',showinfo`, "-an", "-f", "null", "-"]);
  const cuts = parseScenes(scene.stderr);
  const edges = [0, ...cuts, sure];
  const sahneler = edges.slice(0, -1).map((bas, i) => ({ bas: round(bas), bit: round(edges[i + 1]) })).filter((s) => s.bit > s.bas);

  let sessizlik_oran: number | null = null;
  let konusma_sn: number | null = null;
  let lufs: number | null = null;
  if (p.audio) {
    const sil = await run(FFMPEG, ["-hide_banner", ...input(video480), "-vn", "-af", `silencedetect=n=${SILENCE_DB}dB:d=${SILENCE_MIN_S}`, "-f", "null", "-"]);
    const silent = Math.min(parseSilences(sil.stderr), sure);
    sessizlik_oran = round(silent / sure, 3);
    konusma_sn = round(Math.max(0, sure - silent));
    const eb = await run(FFMPEG, ["-hide_banner", "-nostats", ...input(video480), "-vn", "-af", "ebur128", "-f", "null", "-"]);
    lufs = parseLufs(eb.stderr);
  }

  const renk_gecisleri = await measureColorShifts(video480);
  await run(FFMPEG, ["-v", "error", "-y", ...input(video480), "-t", "3", "-vf", "fps=4", "-frames:v", "12", "-q:v", "3", join(tmpDir, "kanca_%02d.jpg")]);
  const kancaKareleri = (await readdir(tmpDir)).filter((f) => /^kanca_\d+\.jpg$/.test(f)).sort().map((f) => join(tmpDir, f));

  return {
    sure_sn: sure,
    kirpildi,
    en_boy: aspectOf(p.video.width, p.video.height),
    ses_var: Boolean(p.audio),
    sahneler,
    kesme_10sn: round((sahneler.length - 1) / sure * 10, 1),
    konusma_sn,
    sessizlik_oran,
    lufs,
    renk_gecisleri,
    kancaKareleri,
    video480,
  };
}

// Karusel: slayt görsellerini en çok 1080 px genişliğe küçültür (model girdisi); görsel dosya sayısı slayt sayısıdır.
export async function measureImages(paths: string[], tmpDir: string): Promise<ImageMeasure> {
  const kareler: string[] = [];
  let en_boy: string | null = null;
  for (const [i, src] of paths.entries()) {
    const p = await probe(src, "image2");
    if (!p.video?.width || !p.video.height) throw new MediaError("invalid_media", "File is not a readable image");
    if (i === 0) en_boy = aspectOf(p.video.width, p.video.height);
    const out = join(tmpDir, `slayt_${String(i + 1).padStart(2, "0")}.jpg`);
    await run(FFMPEG, ["-v", "error", "-y", ...input(src, "image2"), "-vf", "scale='min(1080,iw)':-2", "-frames:v", "1", "-q:v", "3", out]);
    kareler.push(out);
  }
  return { slayt_sayisi: paths.length, en_boy, kareler };
}
