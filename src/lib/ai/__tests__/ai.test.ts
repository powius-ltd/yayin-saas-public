import { afterEach, describe, expect, it, vi } from "vitest";
import { claudeAi, draftRequestBody, MESSAGES_URL, validateDraft } from "../claude";
import { fixtureAi } from "../fixture";
import { getAiSource } from "../source";
import type { DraftInput } from "../types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const input: DraftInput = {
  bio: "Online beslenme ve yaşam koçu. 12 haftalık grup programı. Başvuru: wa.me/905550000000",
  captions: ["Kahvaltıda en sık yapılan hata #beslenme", "Danışan hikayesi, DM'e yaz #beslenme #kocluk"],
  externalUrl: "https://wa.me/905550000000",
  hashtags: ["beslenme", "beslenme", "kocluk"],
};

describe("fixture YZ", () => {
  it("aynı girdi aynı çıktı", async () => {
    expect(await fixtureAi.draftProfile(input)).toEqual(await fixtureAi.draftProfile(input));
  });
  it("wa.me bağlantısı whatsapp; ürün, sağlık, dil, anahtar kelime", async () => {
    const r = await fixtureAi.draftProfile(input);
    if (!r.ok) throw new Error("ok bekleniyordu");
    expect(r.value.channelPrimary).toBe("whatsapp");
    expect(r.value.productType).toBe("group_program");
    expect(r.value.healthSegment).toBe(true);
    expect(r.value.language).toBe("tr");
    expect(r.value.keywords[0]).toBe("beslenme");
    expect(r.value.keywords.length).toBeLessThanOrEqual(10);
    expect(r.value.confidence).toBeGreaterThan(0.5);
  });
  it("boş girdi: boş taslak, güven 0", async () => {
    const r = await fixtureAi.draftProfile({ bio: "", captions: [], externalUrl: null, hashtags: [] });
    expect(r).toMatchObject({ ok: true, value: { productType: null, channelPrimary: null, keywords: [], confidence: 0, healthSegment: null } });
  });
  it("e-posta ve site ikinci kanal; extractKeywords ≤10", async () => {
    const r = await fixtureAi.draftProfile({ bio: "Seramik kursu. info@atolye.example", captions: [], externalUrl: "https://atolye.example", hashtags: [] });
    expect(r).toMatchObject({ ok: true, value: { productType: "course", channelPrimary: "email", channelSecondary: "site" } });
    const k = await fixtureAi.extractKeywords({ bio: "a ".repeat(5) + "alfa bravo charlie delta echo foxtrot golf hotel india juliet kilo lima", captions: [], hashtags: [] });
    expect(k.ok && k.value.length).toBeLessThanOrEqual(10);
  });
  it("AI_SOURCE varsayılanı fixture", () => {
    vi.stubEnv("AI_SOURCE", "");
    expect(getAiSource()).toBe(fixtureAi);
    vi.stubEnv("AI_SOURCE", "claude");
    expect(getAiSource()).toBe(claudeAi);
  });
});

const goodJson = {
  productType: "course", productText: "Kurs", healthSegment: false, audienceText: "Yeni başlayanlar", keywords: ["Seramik", "kurs"],
  language: "tr", priceBand: 2, channelPrimary: "site", channelSecondary: null, confidence: 0.8,
};
const apiResponse = (text: string) =>
  new Response(JSON.stringify({ content: [{ type: "text", text }], usage: { input_tokens: 120, output_tokens: 80 } }), { status: 200 });

describe("claude YZ (sahte fetch)", () => {
  it("anahtarsız ya da modelsiz: not_configured, fetch 0 çağrı", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("AI_MODEL", "m");
    expect(await claudeAi.draftProfile(input)).toEqual({ ok: false, code: "not_configured" });
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    vi.stubEnv("AI_MODEL", "");
    expect(await claudeAi.extractKeywords(input)).toEqual({ ok: false, code: "not_configured" });
    expect(f).not.toHaveBeenCalled();
  });
  it("adres, başlık, gövde; JSON yanıt doğrulanır", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    vi.stubEnv("AI_MODEL", "test-model");
    const f = vi.fn().mockResolvedValue(apiResponse("```json\n" + JSON.stringify(goodJson) + "\n```"));
    vi.stubGlobal("fetch", f);
    const r = await claudeAi.draftProfile(input);
    expect(r).toMatchObject({ ok: true, value: { productType: "course", keywords: ["seramik", "kurs"], priceBand: 2 }, usage: { inputTokens: 120, outputTokens: 80 } });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(MESSAGES_URL);
    expect(init.headers["x-api-key"]).toBe("k");
    expect(init.headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(init.body);
    expect(body).toEqual(draftRequestBody("test-model", input));
    expect(body.model).toBe("test-model");
    expect(body.messages[0].content).toMatch(/^<data>[\s\S]*<\/data>$/);
  });
  it("bozuk yanıt invalid, HTTP hatası/ağ hatası failed", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    vi.stubEnv("AI_MODEL", "m");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(apiResponse("merhaba")));
    expect(await claudeAi.draftProfile(input)).toEqual({ ok: false, code: "invalid" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x", { status: 500 })));
    expect(await claudeAi.draftProfile(input)).toEqual({ ok: false, code: "failed" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ağ")));
    expect(await claudeAi.draftProfile(input)).toEqual({ ok: false, code: "failed" });
  });
  it("validateDraft: geçersiz enum null olur, metin ve liste sınırlanır, eksik anahtar red", () => {
    const v = validateDraft({ ...goodJson, productType: "hack", channelPrimary: "fax", priceBand: 9, productText: "x".repeat(500), keywords: Array.from({ length: 20 }, (_, i) => `k${i}`) });
    expect(v).toMatchObject({ productType: null, channelPrimary: null, priceBand: null });
    expect(v?.productText).toHaveLength(200);
    expect(v?.keywords).toHaveLength(10);
    expect(validateDraft({ productType: "course" })).toBeNull();
    expect(validateDraft([])).toBeNull();
  });
});
