import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { elevenlabsStt, getStt, noneStt, SCRIBE_URL, scribeCostUsd, segmentWords } from "../stt";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "stt-"));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const words = [
  { text: "Merhaba", start: 0.1, end: 0.5, type: "word" }, { text: " ", start: 0.5, end: 0.6, type: "spacing" },
  { text: "arkadaşlar.", start: 0.6, end: 1.1, type: "word" },
  { text: "Bugün", start: 2.5, end: 2.9, type: "word" }, { text: "konu", start: 3.0, end: 3.3, type: "word" },
];

describe("ElevenLabs Scribe (sahte fetch)", () => {
  it("adres, başlık, çok parçalı gövde; kelime zaman damgalı segment + maliyet süreden", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "k-test");
    const audio = join(dir, "a.wav");
    await writeFile(audio, "RIFF....WAVE");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ language_code: "tur", text: "Merhaba arkadaşlar. Bugün konu", words }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await elevenlabsStt.transcribe(audio, 30);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(SCRIBE_URL);
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe("k-test");
    const body = init.body as FormData;
    expect(body.get("model_id")).toBe("scribe_v1");
    expect(body.get("timestamps_granularity")).toBe("word");
    expect(body.get("file")).toBeInstanceOf(Blob);
    if (!r.ok) throw new Error("ok bekleniyordu");
    expect(r.value.kelime).toBe(4);
    expect(r.value.segmentler).toEqual([{ bas: 0.1, bit: 1.1, metin: "Merhaba arkadaşlar." }, { bas: 2.5, bit: 3.3, metin: "Bugün konu" }]);
    expect(r.costUsd).toBe(scribeCostUsd(30));
  });
  it("anahtarsız: not_configured, fetch 0; HTTP hatası: sent=true", async () => {
    const fetchMock = vi.fn(async () => new Response("no", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    expect(await elevenlabsStt.transcribe(join(dir, "yok.wav"), 10)).toEqual({ ok: false, code: "not_configured", sent: false });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    await writeFile(join(dir, "a.wav"), "x");
    expect(await elevenlabsStt.transcribe(join(dir, "a.wav"), 10)).toEqual({ ok: false, code: "failed", sent: true });
  });
  it("STT_SOURCE seçimi ve sessizlikte bölme", () => {
    vi.stubEnv("STT_SOURCE", "elevenlabs");
    expect(getStt()).toBe(elevenlabsStt);
    vi.stubEnv("STT_SOURCE", "");
    expect(getStt()).toBe(noneStt);
    expect(segmentWords([{ text: "a", start: 0, end: 7, type: "word" }, { text: "b", start: 7, end: 7.2, type: "word" }])).toHaveLength(2);
  });
});
