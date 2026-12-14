import { readFile, stat } from "node:fs/promises";
import { buildUserText, responseSchema, SYSTEM_PROMPT } from "../analysis/prompt";
import type { DescribeInput, VideoAiResult, VideoAiSource } from "./video-types";

// Gerçek Gemini çağrısı (VIDEO_AI_SOURCE=gemini): generateContent, TEK istek. GEMINI_API_KEY + GEMINI_MODEL ortamdan.
// Anahtar ya da model yoksa not_configured: ağ çağrısı yok. Testte yalnız sahte fetch; canlıda DENENMEDİ (AK).
// Doğrulanmamış (AK): alan adları snake_case (inline_data, video_metadata), responseSchema türleri, Files API (>20 MB) bu sürümde yok.
export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const INLINE_MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 120_000; // tahmin
const MAX_OUTPUT_TOKENS = 4096; // tahmin

function config(): { key: string; model: string } | null {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  return key && model ? { key, model } : null;
}

type Part = Record<string, unknown>;
const b64 = async (p: string) => (await readFile(p)).toString("base64");

// İstek gövdesi: parça 1 = video (1 kare/sn) ya da slaytlar, parça 2 = kanca kareleri, son parça = sahne listesi + açıklama metni.
export async function requestBody(input: DescribeInput): Promise<Record<string, unknown>> {
  const parts: Part[] = [];
  if (input.bicim === "reels") {
    if (!input.video480) throw new Error("no video");
    if ((await stat(input.video480)).size > INLINE_MAX_BYTES) throw new Error("video too large for inline upload");
    parts.push({ inline_data: { mime_type: "video/mp4", data: await b64(input.video480) }, video_metadata: { fps: 1 } });
    for (const f of input.kancaKareleri) parts.push({ inline_data: { mime_type: "image/jpeg", data: await b64(f) } });
  } else {
    for (const f of input.slaytKareleri ?? []) parts.push({ inline_data: { mime_type: f.endsWith(".png") ? "image/png" : "image/jpeg", data: await b64(f) } });
  }
  if (input.bicim === "reels") parts.push({ text: "Also return dokum: the full speech as time-stamped sentence segments {bas, bit, metin} (seconds), verbatim, and dil (language code)." });
  parts.push({ text: buildUserText({ sahneler: input.sahneler, aciklama: input.aciklama, bicim: input.bicim, slaytSayisi: input.slaytKareleri?.length }) });
  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts }],
    generationConfig: { responseMimeType: "application/json", responseSchema: responseSchema(input.bicim, { dokum: input.bicim === "reels" }), temperature: 0, maxOutputTokens: MAX_OUTPUT_TOKENS },
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
}

async function describe(input: DescribeInput): Promise<VideoAiResult> {
  const cfg = config();
  if (!cfg) return { ok: false, code: "not_configured", sent: false };
  let body: Record<string, unknown>;
  try {
    body = await requestBody(input);
  } catch {
    return { ok: false, code: "failed", sent: false }; // dosya okunamadı/çok büyük: istek çıkmadı
  }
  let res: Response;
  try {
    res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(cfg.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": cfg.key },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, code: "failed", sent: true }; // zaman aşımı olabilir: istek çıkmış sayılır
  }
  if (!res.ok) return { ok: false, code: "failed", sent: true };
  const json = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } } | null;
  const text = json?.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === "string")?.text;
  const value = typeof text === "string" ? parseJson(text) : null;
  if (value === null || typeof value !== "object") return { ok: false, code: "invalid", sent: true };
  return { ok: true, value, usage: { inputTokens: json?.usageMetadata?.promptTokenCount ?? 0, outputTokens: json?.usageMetadata?.candidatesTokenCount ?? 0 } };
}

export const geminiVideoAi: VideoAiSource = {
  modelId: () => config()?.model ?? null,
  describeMedia: describe,
};
