import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { pickFrameTimes, pickHookFrames } from "../../analysis/frames";
import { measureLocal } from "../../analysis/local";
import { synthVideo } from "../../analysis/__tests__/helpers/synth";
import { validateCard } from "../../analysis/validate";
import { DENIED_TOOLS, makeClaudeLocal, readGuard, type UserMessage } from "../claude-local";
import { scribeCostUsd, type SttSource } from "../stt";
import { assertVideoAiAllowed } from "../video-source";
import type { DescribeInput } from "../video-types";

let dir = "";
let input: DescribeInput;
let sure = 0;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "claude-local-"));
  const v = await synthVideo(dir, "src.mp4", { cuts: [1.2, 2.8], duration: 5 });
  const m = await measureLocal(v, dir);
  sure = m.sure_sn;
  input = { bicim: "reels", video480: m.video480, kancaKareleri: m.kancaKareleri, sahneler: m.sahneler, aciklama: "Kariyer ipuçları", sure_sn: m.sure_sn, ses_var: true, shortcode: "T1" };
}, 60_000);
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});
afterEach(() => vi.unstubAllEnvs());

const card = (n: number) => ({
  kanca: { sure_sn: 1, gorunen: "Yüz", soylenen: "Merhaba", ekran_yazisi: null, tip: "soru", ilk_kare: "yuz" },
  sahneler: Array.from({ length: n }, () => ({ cekim: "yuz_konusma", kamera: "sabit", gecis: "kesme", efekt: [], ozet: "Konuşma" })),
  ses: { konusan_var: true, ses_tipi: "kadin", kel_dk: 150, muzik: { var: true, tur: "pop" }, efektler: [] },
  yazi: { var: false, oran: 0, stil: null, konum: null, altyazi: "yok" }, yapi: { sablon: "liste", madde_sayisi: 3, dongu: false }, cta: [], risk: [],
});

function fakeStt(over: Partial<SttSource> = {}) {
  const transcribe = vi.fn(async () => ({ ok: true as const, value: { dil: "tur", metin: "Merhaba dünya.", kelime: 2, segmentler: [{ bas: 0.1, bit: 0.9, metin: "Merhaba dünya." }] }, costUsd: 0.0006 }));
  return { isConfigured: () => true, estimateUsd: () => 0.0034, transcribe, ...over } as SttSource & { transcribe: typeof transcribe };
}

// Sahte SDK: akış girdisini (tek kullanıcı mesajı) tüketir; prompt = ilk metin bloğu, message = tüm mesaj.
function fakeQuery(results: unknown[]) {
  const calls: { prompt: string; message: UserMessage; options: Record<string, unknown> }[] = [];
  const fn = (p: { prompt: AsyncIterable<UserMessage>; options: Record<string, unknown> }) => {
    const n = calls.length;
    const out = results[Math.min(n, results.length - 1)];
    return (async function* () {
      for await (const message of p.prompt) calls.push({ prompt: (message.message.content[0] as { text: string }).text, message, options: p.options });
      yield { type: "system", subtype: "init" };
      yield { type: "result", subtype: "success", is_error: false, result: "", structured_output: out };
    })();
  };
  return { fn, calls };
}

describe("claude-local video kaynağı (sahte SDK)", () => {
  it("kareler tek mesajda zaman etiketli görsel blok, döküm istemde; araç yok, ayar yok; müzik null; döküm döner; kart doğrulanır", async () => {
    vi.stubEnv("STT_SOURCE", "elevenlabs");
    vi.stubEnv("ANTHROPIC_API_KEY", "gizli");
    const stt = fakeStt();
    const q = fakeQuery([card(input.sahneler.length)]);
    const ai = makeClaudeLocal({ query: q.fn, stt: () => stt });
    expect(ai.modelId()).toMatch(/^claude-local\//);
    expect(ai.estimateUsd?.()).toBe(0.0034);
    const r = await ai.describeMedia(input);
    if (!r.ok) throw new Error(`ok bekleniyordu: ${r.code}`);
    expect(r.costUsd).toBe(0.0006);
    const { prompt, options: o } = q.calls[0];
    expect(prompt).toMatch(/\[0\.10-0\.90\] Merhaba dünya\./);
    const content = q.calls[0].message.message.content;
    expect(q.calls).toHaveLength(1);
    const images = content.filter((b) => b.type === "image");
    expect(images.length).toBeGreaterThanOrEqual(8 + 4);
    expect(images.every((b) => b.type === "image" && b.source.type === "base64" && b.source.media_type === "image/jpeg" && b.source.data.length > 100)).toBe(true);
    expect(content.some((b) => b.type === "text" && b.text === "Hook frame at 0.00 s")).toBe(true);
    // her görselden önce etiket
    content.forEach((b, i) => b.type === "image" && expect(content[i - 1].type).toBe("text"));
    expect(prompt).not.toMatch(/\.jpg/);
    expect(r.dokum).toEqual({ dil: "tur", kaynak: "stt", segmentler: [{ bas: 0.1, bit: 0.9, metin: "Merhaba dünya." }] });
    expect(o.tools).toEqual([]);
    expect(o.maxTurns).toBeLessThanOrEqual(4);
    expect(o.allowedTools).toEqual([]);
    expect(o.disallowedTools).toEqual(expect.arrayContaining(["Bash", "Write", "WebFetch", "WebSearch"]));
    expect(DENIED_TOOLS).not.toContain("Read");
    expect(o.settingSources).toEqual([]);
    expect(o.persistSession).toBe(false);
    expect((o.env as Record<string, string>).ANTHROPIC_API_KEY).toBeUndefined();
    expect((o.outputFormat as { type: string }).type).toBe("json_schema");
    expect(String(o.systemPrompt)).toMatch(/No scores/);
    const v = validateCard(r.value, { sure_sn: sure, en_boy: "9:16", kesme_10sn: 1, sahneler: input.sahneler, sessizlik_oran: 0, lufs: -20 });
    expect(v.card.ses.muzik).toMatchObject({ var: null, tur: null });
    expect(v.ihlaller).toEqual([]);
    // İzin: kare klasörü dışı ve Read dışı reddedilir.
    const guard = o.canUseTool as ReturnType<typeof readGuard>;
    await import("node:fs/promises").then((f) => f.writeFile(join(String(o.cwd), "kare.jpg"), "x"));
    expect((await guard("Read", { file_path: join(String(o.cwd), "kare.jpg") })).behavior).toBe("allow");
    expect((await guard("Read", { file_path: "/etc/passwd" })).behavior).toBe("deny");
    expect((await guard("Read", { file_path: `${o.cwd}/../video480.mp4` })).behavior).toBe("deny");
    expect((await guard("Bash", { command: "ls" })).behavior).toBe("deny");
    await symlink("/etc/hostname", join(String(o.cwd), "kacak.jpg"));
    expect((await guard("Read", { file_path: join(String(o.cwd), "kacak.jpg") })).behavior).toBe("deny");
  });

  it("aynı girdinin yeniden denemesinde döküm tekrar ücretlenmez", async () => {
    vi.stubEnv("STT_SOURCE", "elevenlabs");
    const stt = fakeStt();
    const q = fakeQuery([null, card(input.sahneler.length)]);
    const ai = makeClaudeLocal({ query: q.fn, stt: () => stt });
    const same = { ...input };
    const a = await ai.describeMedia(same);
    expect(a).toMatchObject({ ok: false, code: "invalid", sent: true, costUsd: 0.0006 });
    const b = await ai.describeMedia(same);
    expect(b).toMatchObject({ ok: true, costUsd: 0 });
    expect(stt.transcribe).toHaveBeenCalledTimes(1);
  });

  it("STT anahtarsız: not_configured, model çağrılmaz; STT kapalı: dökümsüz, maliyet 0", async () => {
    vi.stubEnv("STT_SOURCE", "elevenlabs");
    const q = fakeQuery([card(input.sahneler.length)]);
    const off = makeClaudeLocal({ query: q.fn, stt: () => fakeStt({ isConfigured: () => false }) });
    expect(await off.describeMedia({ ...input })).toEqual({ ok: false, code: "not_configured", sent: false });
    expect(q.calls).toHaveLength(0);
    vi.stubEnv("STT_SOURCE", "none");
    const none = makeClaudeLocal({ query: q.fn, stt: () => fakeStt() });
    expect(none.estimateUsd?.()).toBe(0);
    const r = await none.describeMedia({ ...input });
    expect(r).toMatchObject({ ok: true, costUsd: 0 });
    expect(q.calls[0].prompt).toMatch(/Transcript: not available/);
  });

  it("SDK hata sonucu: failed; döküm ödenmişse sent=true + maliyet", async () => {
    vi.stubEnv("STT_SOURCE", "elevenlabs");
    const fn = () => (async function* () { yield { type: "result", subtype: "error_max_turns", is_error: true }; })();
    const ai = makeClaudeLocal({ query: fn, stt: () => fakeStt() });
    expect(await ai.describeMedia({ ...input })).toEqual({ ok: false, code: "failed", sent: true, costUsd: 0.0006 });
  });

  it("O2: Scribe isteği çıkıp hata dönerse süreye göre harcanmış sayılır (0 yazılmaz: pipeline ayırmayı iade etmesin)", async () => {
    vi.stubEnv("STT_SOURCE", "elevenlabs");
    const q = fakeQuery([card(input.sahneler.length)]);
    const stt = fakeStt({ transcribe: vi.fn(async () => ({ ok: false as const, code: "failed" as const, sent: true })) });
    const r = await makeClaudeLocal({ query: q.fn, stt: () => stt }).describeMedia({ ...input });
    expect(sure).toBeGreaterThan(0);
    expect(r).toMatchObject({ ok: true, costUsd: scribeCostUsd(sure!) });
    const fail = makeClaudeLocal({ query: () => (async function* () { yield { type: "result", subtype: "error_max_turns", is_error: true }; })(), stt: () => stt });
    expect(await fail.describeMedia({ ...input })).toEqual({ ok: false, code: "failed", sent: true, costUsd: scribeCostUsd(sure!) });
  });

  it("production'da claude-local başlangıçta reddedilir", () => {
    expect(() => assertVideoAiAllowed({ NODE_ENV: "production", VIDEO_AI_SOURCE: "claude-local" })).toThrow(/development only/);
    expect(() => assertVideoAiAllowed({ NODE_ENV: "production", VIDEO_AI_SOURCE: "gemini" })).not.toThrow();
    expect(() => assertVideoAiAllowed({ NODE_ENV: "development", VIDEO_AI_SOURCE: "claude-local" })).not.toThrow();
  });
});

describe("kare seçimi", () => {
  it("sahne ortaları; az sahnede 8'e tamamlanır, çok sahnede 12 ile sınırlı", () => {
    expect(pickFrameTimes([{ bas: 0, bit: 2 }, { bas: 2, bit: 4 }], 4).length).toBeGreaterThanOrEqual(8);
    const many = Array.from({ length: 30 }, (_, i) => ({ bas: i, bit: i + 1 }));
    const t = pickFrameTimes(many, 30);
    expect(t).toHaveLength(12);
    expect([...t].sort((a, b) => a - b)).toEqual(t);
    expect(pickFrameTimes([], null)).toEqual([]);
  });
  it("kanca: 12 kareden 4'ü, 0-3 sn zamanlı", () => {
    const h = pickHookFrames(Array.from({ length: 12 }, (_, i) => `k${i}.jpg`));
    expect(h.map((x) => x.t)).toEqual([0, 1, 1.75, 2.75]);
  });
});
