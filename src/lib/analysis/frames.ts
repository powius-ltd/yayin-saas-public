import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { CLAUDE_FRAMES, HOOK_MAX_SECONDS } from "./config";
import { FFMPEG, run } from "./ffmpeg";

// Görüntü gören (video görmeyen) model için kare ve ses çıkarımı: claude-local kaynağı kullanır.
export type Frame = { path: string; t: number; kind: "kanca" | "sahne" | "slayt" };

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const input = (path: string) => ["-protocol_whitelist", "file", "-f", "mov", "-i", path];

// Sahne ortaları (en çok max; fazlaysa eşit aralıklı seçilir); azsa süreye eşit aralıklı ek zamanlarla min'e tamamlanır.
export function pickFrameTimes(sahneler: { bas: number; bit: number }[], sure: number | null, min: number = CLAUDE_FRAMES.min, max: number = CLAUDE_FRAMES.max): number[] {
  const end = sure ?? sahneler.at(-1)?.bit ?? 0;
  if (end <= 0) return [];
  let times = sahneler.map((s) => (s.bas + s.bit) / 2);
  if (times.length > max) times = Array.from({ length: max }, (_, i) => times[Math.floor((i * times.length) / max)]);
  for (let i = 0; times.length < min && i < min; i++) {
    const t = ((i + 0.5) * end) / min;
    if (!times.some((x) => Math.abs(x - t) < end / (min * 2))) times.push(t);
  }
  return [...new Set(times.map((t) => round(Math.min(Math.max(t, 0), Math.max(0, end - 0.05)))))].sort((a, b) => a - b);
}

// Kanca kareleri 0-3 sn, 4 kare/sn (local.ts): eşit aralıklı `hook` tanesi seçilir.
export function pickHookFrames(kancaKareleri: string[], hook: number = CLAUDE_FRAMES.hook): { path: string; t: number }[] {
  if (kancaKareleri.length === 0) return [];
  const n = Math.min(hook, kancaKareleri.length);
  const idx = [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (kancaKareleri.length - 1)) / Math.max(1, n - 1))))];
  return idx.map((i) => ({ path: kancaKareleri[i], t: Math.min(round(i / 4), HOOK_MAX_SECONDS) }));
}

const name = (kind: Frame["kind"], i: number, t: number) => `${String(i + 1).padStart(2, "0")}_${kind}_${t.toFixed(2)}s.jpg`;

// Tüm kareler tek klasöre (modelin okuyabildiği tek yer) zaman damgalı adla yazılır.
export async function extractFrames(args: { video480: string; kancaKareleri: string[]; sahneler: { bas: number; bit: number }[]; sure: number | null; outDir: string }): Promise<Frame[]> {
  const frames: Frame[] = [];
  for (const h of pickHookFrames(args.kancaKareleri)) {
    const path = join(args.outDir, name("kanca", frames.length, h.t));
    await copyFile(h.path, path);
    frames.push({ path, t: h.t, kind: "kanca" });
  }
  for (const t of pickFrameTimes(args.sahneler, args.sure)) {
    const path = join(args.outDir, name("sahne", frames.length, t));
    await run(FFMPEG, ["-v", "error", "-y", "-ss", String(t), ...input(args.video480), "-frames:v", "1", "-q:v", "3", path], 30_000);
    frames.push({ path, t, kind: "sahne" });
  }
  return frames;
}

export async function copySlides(slaytKareleri: string[], outDir: string): Promise<Frame[]> {
  const frames: Frame[] = [];
  for (const [i, src] of slaytKareleri.entries()) {
    const path = join(outDir, name("slayt", i, i + 1).replace(/_[\d.]+s\.jpg$/, ".jpg"));
    await copyFile(src, path);
    frames.push({ path, t: i + 1, kind: "slayt" });
  }
  return frames;
}

// Ses dökümü girdisi: mono 16 kHz WAV.
export async function extractAudio(video480: string, outPath: string): Promise<string> {
  await run(FFMPEG, ["-v", "error", "-y", ...input(video480), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", outPath], 60_000);
  return outPath;
}
