import { SAT_COLOR_MIN, SAT_GRAY_MAX, SAT_MAX_GAP_S, SAT_MIN_RUN, SAT_SAMPLE_FPS } from "./config";
import { FFMPEG, run } from "./ffmpeg";

// Renk geçişi (siyah-beyaz ↔ renkli) [Y]: ffmpeg signalstats doygunluk ortalaması (SATAVG) örneklenir; sahne eşiği bu geçişi
// kesme saymaz (canlı deneme 1). Geçiş: en az SAT_MIN_RUN gri örnek, ardından SAT_MAX_GAP_S içinde en az SAT_MIN_RUN renkli örnek.
// Yalnız gri → renkli yön: ters yön (renkli → koyu/gri) canlı deneme 2'de siyah zeminli ürün kapağına kesmeydi, efekt değil.
export type SatSample = { t: number; sat: number };

export function parseSaturation(stderr: string): SatSample[] {
  const out: SatSample[] = [];
  let t: number | null = null;
  for (const line of stderr.split("\n")) {
    const pt = line.match(/pts_time:([\d.]+)/);
    if (pt) t = Number(pt[1]);
    const sv = line.match(/lavfi\.signalstats\.SATAVG=([\d.]+)/);
    if (sv && t !== null) {
      out.push({ t, sat: Number(sv[1]) });
      t = null;
    }
  }
  return out;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function detectColorShifts(samples: SatSample[]): number[] {
  const cls = samples.map((s) => (s.sat <= SAT_GRAY_MAX ? "g" : s.sat >= SAT_COLOR_MIN ? "c" : "m"));
  const runs: { k: "g" | "c"; i: number; j: number }[] = []; // ardışık gri/renkli diziler (ara "m" örnekleri diziyi bölmez, aralığa girer)
  cls.forEach((k, i) => {
    if (k === "m") return;
    const last = runs.at(-1);
    if (last && last.k === k && cls.slice(last.j + 1, i).every((x) => x === "m")) last.j = i;
    else runs.push({ k, i, j: i });
  });
  const long = runs.filter((r) => r.j - r.i + 1 >= SAT_MIN_RUN);
  const times: number[] = [];
  for (let n = 1; n < long.length; n++) {
    const a = long[n - 1];
    const b = long[n];
    if (a.k !== "g" || b.k !== "c") continue;
    if (samples[b.i].t - samples[a.j].t > SAT_MAX_GAP_S) continue;
    times.push(round((samples[a.j].t + samples[b.i].t) / 2));
  }
  return times;
}

const input = (path: string) => ["-protocol_whitelist", "file", "-f", "mov", "-i", path];

export async function measureColorShifts(video480: string): Promise<number[]> {
  const r = await run(FFMPEG, ["-hide_banner", ...input(video480), "-vf", `fps=${SAT_SAMPLE_FPS},signalstats,metadata=print:key=lavfi.signalstats.SATAVG`, "-an", "-f", "null", "-"]);
  return detectColorShifts(parseSaturation(r.stderr));
}
