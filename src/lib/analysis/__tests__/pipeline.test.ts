import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureVideoAi } from "@/lib/ai/video-fixture";
import type { VideoAiSource } from "@/lib/ai/video-types";
import { monthKey } from "@/lib/billing/usage";
import { analyzePost } from "../pipeline";
import { addCompetitorPost, addOwnItem, cleanup, localEnv, makeWorkspace, type TestWs } from "./helpers/db";

const env = localEnv();
const run = env ? describe : describe.skip;
const stamp = Date.now().toString(36);
const code = (s: string) => `PL${s}${stamp}`;
// Paralel test dosyaları aynı /tmp'yi kullanır: bu dosyanın işi kendi TMPDIR'inde çalışır, sayım yalnız ona bakar.
const ownTmp = mkdtempSync(join(tmpdir(), "pl-tmp-"));
process.env.TMPDIR = ownTmp;
const tmpDirs = () => readdirSync(ownTmp).filter((n) => n.startsWith("yay-analysis-")).length;
const failing = (code: "not_configured" | "failed" | "invalid", sent: boolean): VideoAiSource => ({ modelId: () => "fx", describeMedia: async () => ({ ok: false, code, sent }) });

run("analyzePost boru hattı (sahte medya + sahte model, yerel DB)", () => {
  let admin: SupabaseClient;
  let A: TestWs, B: TestWs;
  const shortcodes: string[] = [];
  const month = monthKey(new Date());
  const row = async (ws: string) => (await admin.from("usage_monthly").select("apify_usd, llm_usd, analyses, estimated").eq("workspace_id", ws).eq("month", month).maybeSingle()).data as { apify_usd: number; llm_usd: number; analyses: number; estimated: boolean } | null;
  const sc = (s: string) => {
    const c = code(s);
    shortcodes.push(c);
    return c;
  };
  const setUsage = (ws: string, v: Record<string, number>) => admin.from("usage_monthly").upsert({ workspace_id: ws, month, ...v }, { onConflict: "workspace_id,month" });

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    A = await makeWorkspace(admin, env!, `pl-a-${stamp}@example.test`);
    B = await makeWorkspace(admin, env!, `pl-b-${stamp}@example.test`);
  }, 60_000);
  afterAll(async () => {
    rmSync(ownTmp, { recursive: true, force: true });
    await cleanup(admin, [A, B].filter(Boolean), shortcodes);
  });

  it("aynı shortcode iki workspace'ten (rakip + kendi): 1 analiz; ikinci $0, kota düşmez; kart biçimi aynı; estimated=true", async () => {
    const s = sc("same");
    const pa = await addCompetitorPost(admin, A.ws, s);
    const pb = await addOwnItem(admin, B.ws, s);
    const r1 = await analyzePost(admin, { source: "competitor", postId: pa, workspaceId: A.ws, trigger: "manual" });
    expect(r1.status).toBe("done");
    expect(r1.cached).toBe(false);
    expect(r1.costUsd).toBeGreaterThan(0);
    const ua = await row(A.ws);
    expect(ua!.analyses).toBe(1);
    expect(ua!.estimated).toBe(true);
    expect(Number(ua!.apify_usd)).toBeGreaterThan(0);
    const r2 = await analyzePost(admin, { source: "own", postId: pb, workspaceId: B.ws, trigger: "manual" });
    expect(r2.status).toBe("done");
    expect(r2.cached).toBe(true);
    expect(r2.costUsd).toBe(0);
    expect(await row(B.ws)).toBeNull();
    expect(Object.keys(r2.card!).sort()).toEqual(Object.keys(r1.card!).sort()); // jsonb anahtar sırasını değiştirir
    expect(r2.card).toEqual(r1.card);
    expect(r1.card!.kanca.tip).toBeTruthy();
    const { data: cache } = await admin.from("post_analysis").select("shortcode").eq("shortcode", s);
    expect(cache).toHaveLength(1);
    const jobs = await admin.from("analysis_jobs").select("source, status, card").eq("shortcode", s);
    expect(jobs.data!.map((j) => j.source).sort()).toEqual(["competitor", "own"]);
    expect(jobs.data!.every((j) => j.status === "done" && j.card)).toBe(true);
  }, 60_000);

  it("kota: 40'ta skipped_quota; %80'de auto reddedilir, manual geçer", async () => {
    await setUsage(A.ws, { analyses: 40, apify_usd: 0, llm_usd: 0 });
    const p1 = await addCompetitorPost(admin, A.ws, sc("q40"));
    const r = await analyzePost(admin, { source: "competitor", postId: p1, workspaceId: A.ws, trigger: "manual" });
    expect(r).toMatchObject({ status: "skipped_quota", error: "quota" });
    await setUsage(A.ws, { analyses: 32 });
    const p2 = await addCompetitorPost(admin, A.ws, sc("q32a"));
    expect(await analyzePost(admin, { source: "competitor", postId: p2, workspaceId: A.ws, trigger: "auto" })).toMatchObject({ status: "skipped_quota", error: "auto_paused" });
    const p3 = await addCompetitorPost(admin, A.ws, sc("q32m"));
    expect((await analyzePost(admin, { source: "competitor", postId: p3, workspaceId: A.ws, trigger: "manual" })).status).toBe("done");
    expect((await row(A.ws))!.analyses).toBe(33);
  }, 60_000);

  it("bütçe tavanında reddedilir; kota ve ayırma geri alınır (istek çıkmadı)", async () => {
    await setUsage(B.ws, { analyses: 2, apify_usd: 1.499, llm_usd: 0 });
    const p = await addCompetitorPost(admin, B.ws, sc("bud"));
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: B.ws, trigger: "manual" });
    expect(r).toMatchObject({ status: "skipped_quota", error: "budget" });
    const u = await row(B.ws);
    expect(u!.analyses).toBe(2);
    expect(Number(u!.apify_usd)).toBeCloseTo(1.499, 6);
  }, 60_000);

  it("model anahtarsız (istek çıkmadı): LLM iadesi, Apify kalır; tmp boş", async () => {
    await setUsage(A.ws, { analyses: 0, apify_usd: 0, llm_usd: 0 });
    const before = tmpDirs();
    const p = await addCompetitorPost(admin, A.ws, sc("nc"));
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: A.ws, trigger: "manual" }, { ai: failing("not_configured", false) });
    expect(r).toMatchObject({ status: "failed", error: "not_configured" });
    const u = await row(A.ws);
    expect(Number(u!.llm_usd)).toBeCloseTo(0, 6);
    expect(Number(u!.apify_usd)).toBeGreaterThan(0);
    expect(tmpDirs()).toBe(before);
  }, 60_000);

  it("istek çıktıktan sonra hata (5xx): ayırma kalır, kota kalır; tmp boş", async () => {
    await setUsage(A.ws, { analyses: 0, apify_usd: 0, llm_usd: 0 });
    const before = tmpDirs();
    const p = await addCompetitorPost(admin, A.ws, sc("5xx"));
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: A.ws, trigger: "manual" }, { ai: failing("failed", true) });
    expect(r).toMatchObject({ status: "failed", error: "failed" });
    const u = await row(A.ws);
    expect(Number(u!.llm_usd)).toBeGreaterThan(0);
    expect(u!.analyses).toBe(1);
    expect(tmpDirs()).toBe(before);
  }, 60_000);

  it("puan/skor içeren yanıt geçersiz sayılır: bir yeniden deneme (ikinci ayırma), sonra failed", async () => {
    await setUsage(A.ws, { analyses: 0, apify_usd: 0, llm_usd: 0 });
    let calls = 0;
    const scoring: VideoAiSource = { modelId: () => "fx", describeMedia: async () => ((calls++), { ok: true, value: { puan: 90 } }) };
    const p = await addCompetitorPost(admin, A.ws, sc("scr"));
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: A.ws, trigger: "manual" }, { ai: scoring });
    expect(r).toMatchObject({ status: "failed", error: "invalid" });
    expect(calls).toBe(2);
    const u = await row(A.ws);
    expect(Number(u!.llm_usd)).toBeCloseTo(2 * 0.0043, 6);
  }, 60_000);

  it("kaynak kendi maliyetini bildirir (claude-local: döküm): ayırma estimateUsd, defter gerçek costUsd; geçersiz denemenin maliyeti de girer", async () => {
    await setUsage(A.ws, { analyses: 0, apify_usd: 0, llm_usd: 0 });
    let calls = 0;
    const own: VideoAiSource = {
      modelId: () => "cl-test",
      estimateUsd: () => 0.002,
      describeMedia: async (i) => (calls++ === 0 ? { ok: false, code: "invalid", sent: true, costUsd: 0.0005 } : { ok: true, value: (await fixtureVideoAi.describeMedia(i) as { value: unknown }).value, costUsd: 0 }),
    };
    const p = await addCompetitorPost(admin, A.ws, sc("own"));
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: A.ws, trigger: "manual" }, { ai: own });
    expect(r.status).toBe("done");
    expect(calls).toBe(2);
    const u = await row(A.ws);
    expect(Number(u!.llm_usd)).toBeCloseTo(0.0005, 6);
    expect(r.costUsd).toBeCloseTo(Number(u!.apify_usd) + 0.0005, 6);
  }, 60_000);

  it("v2: kaynağın dökümü post_analysis.dokum'a yazılır, job.card'a girmez; kart v2", async () => {
    const dokum = { dil: "tur", kaynak: "stt" as const, segmentler: [{ bas: 0, bit: 1.5, metin: "Üç şey söyleyeceğim." }] };
    const own: VideoAiSource = { modelId: () => "cl-dokum", describeMedia: async (i) => ({ ok: true, value: (await fixtureVideoAi.describeMedia(i) as { value: unknown }).value, costUsd: 0, dokum }) };
    const s = sc("dokum");
    const p = await addCompetitorPost(admin, A.ws, s);
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: A.ws, trigger: "manual" }, { ai: own });
    expect(r.status).toBe("done");
    expect(r.card!.v).toBe(2);
    expect(r.card!.anatomi?.bolumler.length).toBeGreaterThan(0);
    expect(r.card!.yapi.madde_sayisi).toBe(3); // dökümde açık sayım ("Üç şey")
    const pa = (await admin.from("post_analysis").select("dokum, card").eq("shortcode", s).single()).data as { dokum: unknown; card: Record<string, unknown> };
    expect(pa.dokum).toEqual(dokum);
    expect(pa.card.dokum).toBeUndefined();
    const job = (await admin.from("analysis_jobs").select("card").eq("workspace_id", A.ws).eq("shortcode", s).single()).data as { card: Record<string, unknown> };
    expect(job.card.dokum).toBeUndefined();
  }, 60_000);

  it("başka workspace'in gönderisi: auth hatası, hiçbir şey yazılmaz", async () => {
    await setUsage(B.ws, { analyses: 0, apify_usd: 0, llm_usd: 0 });
    const p = await addCompetitorPost(admin, A.ws, sc("auth"));
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: B.ws, trigger: "manual" });
    expect(r).toMatchObject({ status: "failed", error: "auth" });
    expect((await row(B.ws))!.analyses).toBe(0);
    expect((await admin.from("analysis_jobs").select("id").eq("workspace_id", B.ws).eq("shortcode", code("auth"))).data).toHaveLength(0);
  }, 60_000);

  it("karusel: aynı kart biçimi, kısmi sonuç partial", async () => {
    await setUsage(A.ws, { analyses: 0, apify_usd: 0, llm_usd: 0 });
    const p = await addCompetitorPost(admin, A.ws, sc("car"), "CAROUSEL_ALBUM");
    const r = await analyzePost(admin, { source: "competitor", postId: p, workspaceId: A.ws, trigger: "manual" }, { ai: fixtureVideoAi });
    expect(r.status).toBe("done");
    expect(r.card!.bicim).toBe("carousel");
    expect(r.card!.karusel!.slaytlar.length).toBeGreaterThan(0);
    const p2 = await addCompetitorPost(admin, A.ws, sc("kis"));
    const kismi = { fetchMedia: async (req: { bicim: "reels" | "carousel" }) => ({ durum: "kismi" as const, bicim: req.bicim, videoPath: null, imagePaths: [], coverUrl: null, apify: {}, reason: "no_media" as const }) };
    const r2 = await analyzePost(admin, { source: "competitor", postId: p2, workspaceId: A.ws, trigger: "manual" }, { media: kismi });
    expect(r2.status).toBe("partial");
    expect(r2.card!.durum).toBe("kismi");
    expect(r2.card!.sahneler).toEqual([]);
    const { data } = await admin.from("post_analysis").select("durum").eq("shortcode", code("kis")).single();
    expect(data!.durum).toBe("kismi");
  }, 90_000);
});
