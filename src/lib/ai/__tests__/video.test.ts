import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateCard } from "../../analysis/validate";
import { FORBIDDEN_KEY } from "../../analysis/schema";
import { responseSchema, SYSTEM_PROMPT } from "../../analysis/prompt";
import { GEMINI_BASE, geminiVideoAi } from "../gemini";
import { fixtureVideoAi } from "../video-fixture";
import { describeMedia, getVideoAi } from "../video-source";
import type { DescribeInput } from "../video-types";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "video-ai-"));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const scenes = [{ bas: 0, bit: 2 }, { bas: 2, bit: 4.5 }, { bas: 4.5, bit: 8 }];
const base: DescribeInput = { bicim: "reels", video480: null, kancaKareleri: [], sahneler: scenes, aciklama: "Kahvaltı hataları", shortcode: "ABC123" };

async function files(): Promise<DescribeInput> {
  const v = join(dir, "v.mp4");
  const k1 = join(dir, "k1.jpg");
  const k2 = join(dir, "k2.jpg");
  await Promise.all([writeFile(v, "video-bytes"), writeFile(k1, "f1"), writeFile(k2, "f2")]);
  return { ...base, video480: v, kancaKareleri: [k1, k2] };
}

describe("fixture video kaynağı", () => {
  it("aynı girdi aynı çıktı; farklı shortcode farklı etiket olabilir", async () => {
    const a = await fixtureVideoAi.describeMedia(base);
    expect(a).toEqual(await fixtureVideoAi.describeMedia(base));
    expect(a.ok).toBe(true);
  });
  it("sahne etiketi sayısı yerel sahne sayısına uyar ve doğrulayıcıdan ihlalsiz geçer", async () => {
    for (const sc of ["ABC123", "ZZZ999"]) {
      const r = await fixtureVideoAi.describeMedia({ ...base, shortcode: sc });
      if (!r.ok) throw new Error("ok bekleniyordu");
      const v = validateCard(r.value, { sure_sn: 8, en_boy: "9:16", kesme_10sn: 2, sahneler: scenes, sessizlik_oran: 0.1, lufs: -14 });
      expect(v.ihlaller).toEqual([]);
      expect(v.card.sahneler).toHaveLength(3);
    }
  });
  it("tarif (fixtureHints) varsa sahne etiketleri sahne sayısına uydurulur", async () => {
    const hints = { kanca: { tip: "soru" }, sahne_etiketleri: [{ cekim: "b_roll" }, { cekim: "urun" }] };
    const r = await fixtureVideoAi.describeMedia({ ...base, fixtureHints: hints });
    if (!r.ok) throw new Error("ok bekleniyordu");
    const out = r.value as { sahneler: { cekim: string }[]; kanca: { tip: string } };
    expect(out.sahneler.map((s) => s.cekim)).toEqual(["b_roll", "urun", "b_roll"]);
    expect(out.kanca.tip).toBe("soru");
  });
  it("karusel: slayt sayısı kare sayısına uyar", async () => {
    const r = await fixtureVideoAi.describeMedia({ ...base, bicim: "carousel", sahneler: [], slaytKareleri: ["a.png", "b.png"] });
    if (!r.ok) throw new Error("ok bekleniyordu");
    expect((r.value as { karusel: { slaytlar: unknown[] } }).karusel.slaytlar).toHaveLength(2);
  });
  it("varsayılan kaynak fixture; describeMedia fetch çağırmaz", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(getVideoAi()).toBe(fixtureVideoAi);
    expect((await describeMedia(base)).ok).toBe(true);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("Gemini kaynağı (sahte fetch)", () => {
  it("anahtarsız/modelsiz not_configured, 0 çağrı, sent=false", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await geminiVideoAi.describeMedia(await files())).toEqual({ ok: false, code: "not_configured", sent: false });
    vi.stubEnv("GEMINI_API_KEY", "k");
    expect((await geminiVideoAi.describeMedia(await files())).ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
    expect(geminiVideoAi.modelId()).toBeNull();
  });

  it("adres, model, başlık; gövdede video + kanca kareleri + sahne listesi + şema + puan yok talimatı", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-test");
    const f = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"kanca":{"tip":"soru"}}' }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200 } }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const r = await geminiVideoAi.describeMedia(await files());
    expect(r).toEqual({ ok: true, value: { kanca: { tip: "soru" } }, usage: { inputTokens: 1000, outputTokens: 200 } });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${GEMINI_BASE}/gemini-test:generateContent`);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(init.body as string);
    const parts = body.contents[0].parts;
    expect(parts[0].inline_data.mime_type).toBe("video/mp4");
    expect(parts[0].video_metadata.fps).toBe(1);
    expect(parts.filter((p: { inline_data?: { mime_type: string } }) => p.inline_data?.mime_type === "image/jpeg")).toHaveLength(2);
    expect(parts.at(-1).text).toContain("exactly 3 items");
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema.properties.sahneler).toBeTruthy();
    expect(body.systemInstruction.parts[0].text).toMatch(/no scores, no ratings, no predictions/i);
    expect(JSON.stringify(body.generationConfig.responseSchema)).not.toMatch(FORBIDDEN_KEY);
    expect(init.body as string).not.toContain("test-key");
  });

  it("5xx, geçersiz JSON ve ağ hatası: istek çıkmış sayılır (sent=true)", async () => {
    vi.stubEnv("GEMINI_API_KEY", "k");
    vi.stubEnv("GEMINI_MODEL", "m");
    const input = await files();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 503 })));
    expect(await geminiVideoAi.describeMedia(input)).toEqual({ ok: false, code: "failed", sent: true });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "not json" }] } }] }), { status: 200 })));
    expect(await geminiVideoAi.describeMedia(input)).toEqual({ ok: false, code: "invalid", sent: true });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("boom"); }));
    expect(await geminiVideoAi.describeMedia(input)).toEqual({ ok: false, code: "failed", sent: true });
  });

  it("video dosyası okunamazsa istek çıkmaz (sent=false)", async () => {
    vi.stubEnv("GEMINI_API_KEY", "k");
    vi.stubEnv("GEMINI_MODEL", "m");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await geminiVideoAi.describeMedia({ ...base, video480: join(dir, "yok.mp4") })).toEqual({ ok: false, code: "failed", sent: false });
    expect(f).not.toHaveBeenCalled();
  });

  it("prompt ve şema: puan/skor anahtarı yok, karuselde slayt şeması", () => {
    expect(SYSTEM_PROMPT).toMatch(/no scores/i);
    expect(JSON.stringify(responseSchema("reels"))).not.toMatch(FORBIDDEN_KEY);
    expect(JSON.stringify(responseSchema("carousel"))).toContain("slaytlar");
  });
});
