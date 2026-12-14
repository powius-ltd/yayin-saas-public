import { join } from "node:path";
import { FFMPEG, run } from "../ffmpeg";

// (fixture kaynağı ve testler ortak) lavfi ile sentetik video: tek renk bölümler (kesme = renk değişimi) + sinüs ses (bir aralık sessiz). Repoya gerçek video girmez.
export type SynthSpec = {
  cuts: number[]; // kesme anları (sn); ilk 0 değil, son = süre
  duration: number;
  silence?: [number, number]; // sessiz aralık (sn)
  audio?: boolean;
  size?: string;
};

const COLORS = ["red", "blue", "green", "yellow", "white", "black", "magenta", "cyan"];

export async function synthVideo(dir: string, name: string, spec: SynthSpec): Promise<string> {
  const out = join(dir, name);
  const size = spec.size ?? "270x480";
  const edges = [0, ...spec.cuts, spec.duration];
  const args = ["-v", "error", "-y"];
  edges.slice(0, -1).forEach((s, i) => args.push("-f", "lavfi", "-i", `color=c=${COLORS[i % COLORS.length]}:s=${size}:r=25:d=${(edges[i + 1] - s).toFixed(3)}`));
  const n = edges.length - 1;
  const withAudio = spec.audio !== false;
  if (withAudio) {
    const vol = spec.silence ? `,volume=enable='between(t,${spec.silence[0]},${spec.silence[1]})':volume=0` : "";
    args.push("-f", "lavfi", "-i", `sine=f=440:d=${spec.duration}${vol}`);
  }
  const concat = `${Array.from({ length: n }, (_, i) => `[${i}:v]`).join("")}concat=n=${n}:v=1:a=0[v]`;
  args.push("-filter_complex", concat, "-map", "[v]");
  if (withAudio) args.push("-map", `${n}:a`, "-c:a", "aac");
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-t", String(spec.duration), out);
  await run(FFMPEG, args, 60_000);
  return out;
}

// Sentetik karusel slaydı: tek renk png.
export async function synthImage(dir: string, name: string, color: string, size = "540x675"): Promise<string> {
  const out = join(dir, name);
  await run(FFMPEG, ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${color}:s=${size}`, "-frames:v", "1", out], 30_000);
  return out;
}
