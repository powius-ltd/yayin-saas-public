import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ffmpeg/ffprobe çağrıları: kabuk yok (execFile), zaman aşımı var, çıktı sınırlı.
export const FFMPEG = process.env.FFMPEG_PATH ?? "ffmpeg";
export const FFPROBE = process.env.FFPROBE_PATH ?? "ffprobe";
export const DEFAULT_TIMEOUT_MS = 120_000;

export type MediaErrorCode = "invalid_media" | "tool_missing" | "timeout" | "failed";

export class MediaError extends Error {
  constructor(
    public code: MediaErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type ExecResult = { stdout: string; stderr: string };

export function run(bin: string, args: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      if (!err) return resolve({ stdout, stderr });
      const e = err as NodeJS.ErrnoException & { killed?: boolean; code?: string | number };
      if (e.code === "ENOENT") return reject(new MediaError("tool_missing", "ffmpeg is not installed"));
      if (e.killed) return reject(new MediaError("timeout", "Media processing timed out"));
      reject(new MediaError("failed", "Media processing failed"));
    });
  });
}

// Geçici dizin: iş bitince (hata dahil) silinir.
export async function withTmpDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "yay-analysis-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
