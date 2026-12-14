import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { VideoAiSource } from "@/lib/ai/video-types";
import { monthKey, usage } from "@/lib/billing/usage";
import { APIFY_POST_EST_USD, GEMINI_EST_USD } from "../config";
import { fixtureMedia } from "../media/fixture";
import type { MediaSource } from "../media/types";
import { analyzePost } from "../pipeline";
import { addCompetitorPost, cleanup, localEnv, makeWorkspace, type TestWs } from "./helpers/db";

// Güvenlik incelemesi düzeltmeleri (O1 iade, O2 heartbeat, O3 önbellek/yapılandırma, D2 global sigorta, D3 ayırma hatası).
const env = localEnv();
const run = env ? describe : describe.skip;
const stamp = Date.now().toString(36);
const A_ = APIFY_POST_EST_USD;
const L_ = GEMINI_EST_USD;

const partial = (reason: "download_failed" | "actor_failed" | "no_media" | "too_large"): MediaSource => ({
  fetchMedia: async (req) => ({ durum: "kismi", bicim: req.bicim, videoPath: null, imagePaths: [], coverUrl: null, apify: {}, reason }),
});

run("analyzePost güvenlik düzeltmeleri (yerel DB)", () => {
  let admin: SupabaseClient;
  let W: TestWs;
  const shortcodes: string[] = [];
  const month = monthKey(new Date());
  const sc = (s: string) => {
    const c = `SF${s}${stamp}`;
    shortcodes.push(c);
    return c;
  };
  const row = async () => (await admin.from("usage_monthly").select("apify_usd, llm_usd, analyses").eq("workspace_id", W.ws).eq("month", month).maybeSingle()).data as { apify_usd: number; llm_usd: number; analyses: number } | null;
  const reset = () => admin.from("usage_monthly").upsert({ workspace_id: W.ws, month, analyses: 0, apify_usd: 0, llm_usd: 0 }, { onConflict: "workspace_id,month" });
  const go = async (s: string, deps: Parameters<typeof analyzePost>[2]) => {
    await reset();
    const p = await addCompetitorPost(admin, W.ws, s);
    return analyzePost(admin, { source: "competitor", postId: p, workspaceId: W.ws, trigger: "manual" }, deps);
  };
  const cached = async (s: string) => (await admin.from("post_analysis").select("durum").eq("shortcode", s)).data ?? [];

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    W = await makeWorkspace(admin, env!, `sf-${stamp}@example.test`);
  }, 60_000);
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await cleanup(admin, W ? [W] : [], shortcodes);
  });

  it("O1+D2: invalid sonra sent:false → yalnız ikinci denemenin ayırması iade; ilk çağrının token maliyeti deftere ve global sigortaya yazılır", async () => {
    const global: number[] = [];
    const orig = usage.globalReserve.bind(usage);
    vi.spyOn(usage, "globalReserve").mockImplementation(async (a, usd, ...rest) => (global.push(usd), orig(a, usd, ...rest)));
    const origAdd = usage.globalAdd.bind(usage); // iade/düzeltme koşulsuz yazımla (0015)
    vi.spyOn(usage, "globalAdd").mockImplementation(async (a, usd, ...rest) => (global.push(usd), origAdd(a, usd, ...rest)));
    let calls = 0;
    const ai: VideoAiSource = {
      modelId: () => "fx",
      describeMedia: async () => (++calls === 1 ? { ok: true, value: { puan: 90 }, usage: { inputTokens: 100_000, outputTokens: 10_000 } } : { ok: false, code: "not_configured", sent: false }),
    };
    const r = await go(sc("o1"), { ai });
    expect(r).toMatchObject({ status: "failed", error: "not_configured" });
    expect(calls).toBe(2);
    const tokens = (100_000 * 0.1 + 10_000 * 0.4) / 1_000_000; // GEMINI_PRICE_PER_MTOK
    const u = await row();
    expect(Number(u!.llm_usd)).toBeCloseTo(tokens, 6); // iade edilmedi, gerçek tutara düzeltildi
    expect(Number(u!.apify_usd)).toBeCloseTo(A_, 6);
    expect(u!.analyses).toBe(1);
    expect(global.reduce((a, b) => a + b, 0)).toBeCloseTo(A_ + tokens, 6); // D2: global sigorta net = harcanan
    expect(r.costUsd).toBeCloseTo(A_ + tokens, 6);
  }, 90_000);

  it("O3: geçici medya hatası (indirme/aktör) iş failed, önbelleğe yazılmaz; kalıcı sebep kısmi kart önbelleğe", async () => {
    for (const reason of ["download_failed", "actor_failed"] as const) {
      const s = sc(`t${reason.slice(0, 3)}`);
      expect(await go(s, { media: partial(reason) })).toMatchObject({ status: "failed", error: "media" });
      expect(await cached(s)).toHaveLength(0);
    }
    for (const reason of ["no_media", "too_large"] as const) {
      const s = sc(`p${reason.slice(0, 3)}`);
      expect(await go(s, { media: partial(reason) })).toMatchObject({ status: "partial" });
      expect(await cached(s)).toEqual([{ durum: "kismi" }]);
    }
    const u = await row();
    expect(Number(u!.llm_usd)).toBeCloseTo(0, 6); // model isteği çıkmadı
  }, 90_000);

  it("O3: medya kaynağı yapılandırılmamış (token yok) → ayırmadan önce not_configured, hiçbir şey ayrılmaz", async () => {
    const fetchMedia = vi.fn();
    const r = await go(sc("nt"), { media: { fetchMedia, isConfigured: () => false } });
    expect(r).toMatchObject({ status: "failed", error: "not_configured", costUsd: 0 });
    expect(fetchMedia).not.toHaveBeenCalled();
    const u = await row();
    expect(u!.analyses).toBe(0);
    expect(Number(u!.apify_usd)).toBe(0);
  }, 60_000);

  it("O2: kilit kaybı — 1. kontrol: hiçbir şey ayrılmaz; 2.: tüm ayırma iade, medya çağrılmaz; 3.: model çağrılmaz, Apify kalır", async () => {
    const mediaCalls = vi.fn();
    const aiCalls = vi.fn();
    const media: MediaSource = { fetchMedia: async (req, dir) => (mediaCalls(), fixtureMedia.fetchMedia(req, dir)) }; // gerçek (sentetik) video: ölçüm geçer
    const ai: VideoAiSource = { modelId: () => "fx", describeMedia: async () => (aiCalls(), { ok: false, code: "failed", sent: true }) };
    const failAt = (n: number) => {
      let i = 0;
      return async () => ++i < n;
    };
    const s1 = sc("l1");
    expect(await go(s1, { media, ai, heartbeat: failAt(1) })).toMatchObject({ status: "failed", error: "lock_lost" });
    expect(await row()).toMatchObject({ analyses: 0, apify_usd: 0 });
    const s2 = sc("l2");
    expect(await go(s2, { media, ai, heartbeat: failAt(2) })).toMatchObject({ error: "lock_lost" });
    const u2 = await row();
    expect(u2!.analyses).toBe(0);
    expect(Number(u2!.apify_usd)).toBeCloseTo(0, 6);
    expect(Number(u2!.llm_usd)).toBeCloseTo(0, 6);
    expect(mediaCalls).not.toHaveBeenCalled();
    const s3 = sc("l3");
    expect(await go(s3, { media, ai, heartbeat: failAt(3) })).toMatchObject({ error: "lock_lost" });
    expect(mediaCalls).toHaveBeenCalledTimes(1);
    expect(aiCalls).not.toHaveBeenCalled();
    const u3 = await row();
    expect(Number(u3!.apify_usd)).toBeCloseTo(A_, 6); // istek çıkmıştı: kalır
    expect(Number(u3!.llm_usd)).toBeCloseTo(0, 6);
    expect(u3!.analyses).toBe(1);
    // iş satırı başka işçiye ait: bu süreç yazmaz (status running kalır)
    const { data } = await admin.from("analysis_jobs").select("status").eq("shortcode", s3).single();
    expect(data!.status).toBe("running");
  }, 120_000);

  it("D3: ayırma sırasında hata (bütçe ayırma fırlatır) → kota ve global sigorta geri alınır, iş failed", async () => {
    const global: number[] = [];
    const orig = usage.globalReserve.bind(usage);
    vi.spyOn(usage, "globalReserve").mockImplementation(async (a, usd, ...rest) => (global.push(usd), orig(a, usd, ...rest)));
    const origAdd = usage.globalAdd.bind(usage); // iade/düzeltme koşulsuz yazımla (0015)
    vi.spyOn(usage, "globalAdd").mockImplementation(async (a, usd, ...rest) => (global.push(usd), origAdd(a, usd, ...rest)));
    vi.spyOn(usage, "reserve").mockRejectedValueOnce(new Error("db down"));
    const fetchMedia = vi.fn();
    const r = await go(sc("d3"), { media: { fetchMedia } });
    expect(r).toMatchObject({ status: "failed", error: "internal", costUsd: 0 });
    expect(fetchMedia).not.toHaveBeenCalled();
    expect((await row())!.analyses).toBe(0);
    expect(global.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 9);
    expect(global.length).toBe(2); // ayır + geri al
  }, 60_000);
  it("O3 (0015): pozitif token düzeltmesi global tavana yakınken de global deftere yazılır (koşulsuz global_spend_add)", async () => {
    const now = new Date("2032-03-07T10:00:00Z"); // yalnız bu test için ayrı gün
    const day = "2032-03-07";
    await admin.from("global_spend").delete().eq("day", day);
    const ai: VideoAiSource = { modelId: () => "fx", describeMedia: async () => ({ ok: true, value: { puan: 90 }, usage: { inputTokens: 1_000_000, outputTokens: 100_000 } }) };
    const tokens = (1_000_000 * 0.1 + 100_000 * 0.4) / 1_000_000; // L_'nin çok üstünde
    await go(sc("o3g"), { ai, now, globalCap: A_ + L_ + 1e-6 }); // ilk ayırma tam sığar, düzeltme sığmaz
    const g = (await admin.from("global_spend").select("usd").eq("day", day).single()).data as { usd: number };
    expect(Number(g.usd)).toBeGreaterThan(A_ + L_ + 1e-6); // eskiden globalReserve false döner, yutulurdu
    expect(Number(g.usd)).toBeCloseTo(A_ + tokens, 6); // ilk (geçersiz) çağrı gerçek tutarla; ikinci deneme sigortaya sığmaz, çıkmaz
    await admin.from("global_spend").delete().eq("day", day);
  }, 120_000);

  it("B1: medya aktörü 408/429 tekrarı öncesi global + workspace ayırır; ayırma reddedilirse tekrar yok, global geri", async () => {
    // Kaynak: aktör bir kez 429 almış gibi kancayı çağırır; izin gelirse ikinci (ücretli) koşu; sonuç kısmi (model çağrılmaz).
    let retried = 0;
    const media: MediaSource = {
      fetchMedia: async (req, _dir, hooks) => {
        if (hooks?.beforeRetry && (await hooks.beforeRetry())) retried++;
        return { durum: "kismi", bicim: req.bicim, videoPath: null, imagePaths: [], coverUrl: null, apify: {}, reason: "actor_failed" };
      },
    };
    const ok = await go(sc("b1a"), { media });
    expect(retried).toBe(1);
    expect(ok.costUsd).toBeCloseTo(2 * A_, 9); // tekrar kendi ayırmasıyla
    expect(Number((await row())!.apify_usd)).toBeCloseTo(2 * A_, 6);

    const global: number[] = [];
    const origG = usage.globalReserve.bind(usage);
    const origAdd = usage.globalAdd.bind(usage);
    const origR = usage.reserve.bind(usage);
    vi.spyOn(usage, "globalReserve").mockImplementation(async (a, usd, ...rest) => (global.push(usd), origG(a, usd, ...rest)));
    vi.spyOn(usage, "globalAdd").mockImplementation(async (a, usd, ...rest) => (global.push(usd), origAdd(a, usd, ...rest)));
    vi.spyOn(usage, "reserve").mockImplementation(async (a, w, amt, ...rest) => (amt.llmUsd === undefined && amt.apifyUsd === A_ ? false : origR(a, w, amt, ...rest)));
    retried = 0;
    const denied = await go(sc("b1d"), { media });
    expect(retried).toBe(0);
    expect(denied.costUsd).toBeCloseTo(A_, 9);
    expect(Number((await row())!.apify_usd)).toBeCloseTo(A_, 6);
    expect(global).toContain(A_); // tekrar için global ayrıldı...
    expect(global).toContain(-A_); // ...workspace reddedince geri alındı
    expect(global.reduce((a, b) => a + b, 0)).toBeCloseTo(A_, 9); // net: yalnız ilk koşu (L iade edildi)
  }, 60_000);

  it("B4: beklenmedik hata (model ikinci denemede fırlatır) → ilk denemenin gerçek token maliyeti deftere düzeltilir", async () => {
    const media: MediaSource = { fetchMedia: (req, dir) => fixtureMedia.fetchMedia(req, dir) };
    let calls = 0;
    const ai: VideoAiSource = {
      modelId: () => "fx",
      describeMedia: async () => {
        if (++calls === 2) throw new Error("boom");
        return { ok: true, value: { puan: 90 }, usage: { inputTokens: 100_000, outputTokens: 10_000 } }; // geçersiz: tekrar
      },
    };
    const r = await go(sc("b4"), { media, ai });
    expect(r).toMatchObject({ status: "failed", error: "internal" });
    expect(calls).toBe(2);
    const tokens = (100_000 * 0.1 + 10_000 * 0.4) / 1_000_000;
    const u = await row();
    expect(Number(u!.llm_usd)).toBeCloseTo(tokens, 6); // eskiden 2 × L_ (tahmin) kalırdı
    expect(r.costUsd).toBeCloseTo(A_ + tokens, 9);
  }, 120_000);

  it("D3: ikinci denemeden önce kilit kaybı → ilk denemenin gerçek token maliyeti deftere düzeltilir", async () => {
    const media: MediaSource = { fetchMedia: (req, dir) => fixtureMedia.fetchMedia(req, dir) };
    let calls = 0;
    const ai: VideoAiSource = { modelId: () => "fx", describeMedia: async () => (calls++, { ok: true, value: { puan: 90 }, usage: { inputTokens: 100_000, outputTokens: 10_000 } }) };
    let beats = 0;
    const heartbeat = async () => ++beats < 4; // 4. kalp atışı (ikinci deneme öncesi) kilit kaybı
    const r = await go(sc("d3l"), { media, ai, heartbeat });
    expect(r).toMatchObject({ status: "failed", error: "lock_lost" });
    expect(calls).toBe(1);
    const tokens = (100_000 * 0.1 + 10_000 * 0.4) / 1_000_000;
    const u = await row();
    expect(Number(u!.llm_usd)).toBeCloseTo(tokens, 6); // eskiden L_ (tahmin) kalırdı
    expect(Number(u!.apify_usd)).toBeCloseTo(A_, 6);
  }, 120_000);
});
