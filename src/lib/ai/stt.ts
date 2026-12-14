import { readFile } from "node:fs/promises";
import { SCRIBE_EST_USD, SCRIBE_USD_PER_MIN } from "../analysis/config";

// Ses dökümü (STT_SOURCE=elevenlabs | none; varsayılan none). ElevenLabs Scribe: tek istek, kelime zaman damgalı.
// Anahtar ELEVENLABS_API_KEY ortamdan; yoksa not_configured, ağ çağrısı yok. Model ELEVENLABS_STT_MODEL (varsayılan scribe_v1).
export const SCRIBE_URL = "https://api.elevenlabs.io/v1/speech-to-text";
const TIMEOUT_MS = 120_000; // tahmin

export type Segment = { bas: number; bit: number; metin: string };
export type Transcript = { dil: string | null; metin: string; kelime: number; segmentler: Segment[] };
export type SttResult = { ok: true; value: Transcript; costUsd: number } | { ok: false; code: "not_configured" | "failed"; sent: boolean };

export interface SttSource {
  isConfigured(): boolean;
  estimateUsd(): number;
  transcribe(audioPath: string, durationSec: number): Promise<SttResult>;
}

type Word = { text?: string; start?: number; end?: number; type?: string };

// Kelimeleri ~cümle parçalarına toplar: noktalama ya da 0,7 sn sessizlikte ya da 6 sn'de bölünür.
export function segmentWords(words: Word[]): Segment[] {
  const out: Segment[] = [];
  for (const w of words) {
    if (w.type !== "word" || !w.text || typeof w.start !== "number" || typeof w.end !== "number") continue;
    const last = out.at(-1);
    const open = last && !/[.!?]$/.test(last.metin) && w.start - last.bit <= 0.7 && w.end - last.bas <= 6;
    if (last && open) {
      last.bit = w.end;
      last.metin = `${last.metin} ${w.text}`;
    } else out.push({ bas: w.start, bit: w.end, metin: w.text });
  }
  return out.map((s) => ({ bas: Math.round(s.bas * 100) / 100, bit: Math.round(s.bit * 100) / 100, metin: s.metin }));
}

export const scribeCostUsd = (durationSec: number) => Math.round((Math.max(0, durationSec) / 60) * SCRIBE_USD_PER_MIN * 1e6) / 1e6;

export const elevenlabsStt: SttSource = {
  isConfigured: () => Boolean(process.env.ELEVENLABS_API_KEY),
  estimateUsd: () => SCRIBE_EST_USD,
  async transcribe(audioPath, durationSec) {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) return { ok: false, code: "not_configured", sent: false };
    let form: FormData;
    try {
      form = new FormData();
      form.append("model_id", process.env.ELEVENLABS_STT_MODEL || "scribe_v1");
      form.append("timestamps_granularity", "word");
      form.append("tag_audio_events", "false");
      form.append("file", new Blob([await readFile(audioPath)], { type: "audio/wav" }), "audio.wav");
    } catch {
      return { ok: false, code: "failed", sent: false };
    }
    let res: Response;
    try {
      res = await fetch(SCRIBE_URL, { method: "POST", headers: { "xi-api-key": key }, body: form, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return { ok: false, code: "failed", sent: true };
    }
    if (!res.ok) return { ok: false, code: "failed", sent: true };
    const j = (await res.json().catch(() => null)) as { language_code?: string; text?: string; words?: Word[] } | null;
    if (!j || typeof j.text !== "string") return { ok: false, code: "failed", sent: true };
    const words = j.words ?? [];
    return {
      ok: true,
      value: { dil: j.language_code ?? null, metin: j.text.trim(), kelime: words.filter((w) => w.type === "word").length, segmentler: segmentWords(words) },
      costUsd: scribeCostUsd(durationSec),
    };
  },
};

export const noneStt: SttSource = {
  isConfigured: () => false,
  estimateUsd: () => 0,
  transcribe: async () => ({ ok: false, code: "not_configured", sent: false }),
};

export function getStt(): SttSource {
  return process.env.STT_SOURCE === "elevenlabs" ? elevenlabsStt : noneStt;
}
