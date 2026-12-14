import type { SupabaseClient } from "@supabase/supabase-js";
import { getVideoAi } from "@/lib/ai/video-source";
import type { VideoAiSource } from "@/lib/ai/video-types";
import { usage } from "@/lib/billing/usage";
import { getCached, putCached, purgeOld } from "./cache";
import { APIFY_POST_EST_USD, GEMINI_EST_USD, GEMINI_PRICE_PER_MTOK } from "./config";
import { withTmpDir } from "./ffmpeg";
import { AnalysisInputError, loadInput, type AnalysisInput } from "./input";
import { measureImages, measureLocal } from "./local";
import { getMediaSource } from "./media/source";
import type { MediaResult, MediaSource } from "./media/types";
import { PROMPT_V } from "./prompt";
import { canAnalyze, releaseQuota, reserveQuota, type Trigger } from "./quota";
import type { AnalysisCard, AnalysisSource, Dokum, LocalFacts } from "./types";
import { validateCard } from "./validate";

export type AnalyzeArgs = { source: AnalysisSource; postId: string; workspaceId: string; trigger: Trigger; jobId?: string };
export type AnalyzeStatus = "done" | "partial" | "failed" | "skipped_quota";
// error: yalnız kod (kullanıcıya ham sağlayıcı metni gitmez).
export type AnalyzeResult = { status: AnalyzeStatus; card?: AnalysisCard; cached: boolean; costUsd: number; error?: string };
// heartbeat: işçinin kilit tazeleme kancası; false = kilit kaybedildi (başka işçi aldı): ücretli adıma geçilmez, iş yazılmaz.
export type Deps = { media?: MediaSource; ai?: VideoAiSource; now?: Date; globalCap?: number; heartbeat?: () => Promise<boolean> };
// Kalıcı sebepler (kısmi kart ortak önbelleğe yazılır); diğer kısmi sebepler geçicidir (iş failed, önbelleğe yazılmaz).
const PERMANENT_PARTIAL = new Set(["no_media", "too_large"]);

const isEstimated = () => !(process.env.MEDIA_SOURCE === "apify" && process.env.VIDEO_AI_SOURCE === "gemini");
const tokenCost = (u: { inputTokens: number; outputTokens: number }) => (u.inputTokens * GEMINI_PRICE_PER_MTOK.input + u.outputTokens * GEMINI_PRICE_PER_MTOK.output) / 1_000_000;

async function ensureJob(admin: SupabaseClient, a: AnalyzeArgs, input: AnalysisInput, now: Date): Promise<string> {
  const patch = { status: "running", locked_at: now.toISOString(), error: null };
  if (a.jobId) {
    // İşçi kilidi (locked_at) işçide kalır: heartbeat eşleşmesi bozulmasın.
    await admin.from("analysis_jobs").update({ status: "running", error: null }).eq("id", a.jobId).eq("workspace_id", a.workspaceId);
    return a.jobId;
  }
  const { data: ex } = await admin.from("analysis_jobs").select("id").eq("workspace_id", a.workspaceId).eq("shortcode", input.shortcode).maybeSingle();
  if (ex) {
    await admin.from("analysis_jobs").update(patch).eq("id", (ex as { id: string }).id);
    return (ex as { id: string }).id;
  }
  const { data, error } = await admin.from("analysis_jobs").insert({
    workspace_id: a.workspaceId, source: a.source, shortcode: input.shortcode, format: input.bicim, trigger: a.trigger, ...patch,
    ...(a.source === "competitor" ? { competitor_post_id: a.postId } : { content_item_id: a.postId }),
  }).select("id").single();
  if (error || !data) throw new Error("Could not create analysis job");
  return (data as { id: string }).id;
}

function factsOf(input: AnalysisInput, media: MediaResult, modelV: string): LocalFacts {
  return { bicim: input.bicim, shortcode: input.shortcode, sure_sn: null, en_boy: null, kesme_10sn: null, sahneler: [], sessizlik_oran: null, lufs: null, aciklama: input.aciklama, apify: media.apify, prompt_v: PROMPT_V, model: modelV };
}

// Tek motor: önbellek → kota → bütçe ayırma → medya → yerel ölçüm → model → doğrula → yaz. Bütçe/kota İADE KURALI:
// yalnız istek ÇIKMADAN oluşan hatada iade (model anahtarsız, dosya okunamadı, yerel ölçüm düştü); timeout/5xx/doğrulama-sonrası hatada ayırma kalır.
export async function analyzePost(admin: SupabaseClient, args: AnalyzeArgs, deps: Deps = {}): Promise<AnalyzeResult> {
  const now = deps.now ?? new Date();
  const ws = args.workspaceId;
  const ai = deps.ai ?? getVideoAi();
  // Girdi hatası: iş (varsa) kodla başarısız kapanır; kuyrukta "running" takılı kalmaz. Ayırma henüz yapılmadı.
  const failEarly = async (error: string): Promise<AnalyzeResult> => {
    if (args.jobId) await admin.from("analysis_jobs").update({ status: "failed", error, locked_at: null, finished_at: now.toISOString() }).eq("id", args.jobId).eq("workspace_id", ws);
    return { status: "failed", cached: false, costUsd: 0, error };
  };
  let input: AnalysisInput;
  try {
    input = await loadInput(admin, { source: args.source, postId: args.postId });
  } catch (e) {
    return failEarly(e instanceof AnalysisInputError ? e.code : "not_found");
  }
  if (input.workspaceId !== ws) return failEarly("auth"); // iş başka workspace'in gönderisi
  const jobId = await ensureJob(admin, args, input, now);
  const finish = async (r: AnalyzeResult): Promise<AnalyzeResult> => {
    await admin.from("analysis_jobs").update({ status: r.status, card: r.card ?? null, error: r.error ?? null, locked_at: null, finished_at: now.toISOString() }).eq("id", jobId);
    return r;
  };
  const modelV = ai.modelId();
  if (!modelV) return finish({ status: "failed", cached: false, costUsd: 0, error: "not_configured" });
  const mediaSrc = deps.media ?? getMediaSource();
  const alive = async () => (deps.heartbeat ? deps.heartbeat() : true);
  const key = { shortcode: input.shortcode, promptV: PROMPT_V, modelV };

  const hit = await getCached(admin, key, now); // 1) önbellek: $0, kota düşmez
  if (hit) return finish({ status: hit.durum === "tam" ? "done" : "partial", card: hit.card, cached: true, costUsd: 0 });
  // Medya kaynağı yapılandırılmamışsa (ör. Apify token yok) ayırmadan ÖNCE reddedilir: istek çıkmadı, kota/bütçe dokunulmaz.
  if (mediaSrc.isConfigured && !mediaSrc.isConfigured()) return finish({ status: "failed", cached: false, costUsd: 0, error: "not_configured" });
  if (!(await alive())) return { status: "failed", cached: false, costUsd: 0, error: "lock_lost" }; // ücretli adımdan önce

  // 2) kota + bütçe: hepsi atomik; biri reddederse öncekiler geri alınır (henüz istek yok). Hata (fırlatma) halinde de geri alınır.
  const gate = await canAnalyze(admin, ws, args.trigger, now);
  if (!gate.ok) return finish({ status: "skipped_quota", cached: false, costUsd: 0, error: gate.reason });
  const est = isEstimated();
  const A = APIFY_POST_EST_USD;
  const L = ai.estimateUsd ? ai.estimateUsd() : GEMINI_EST_USD;
  let heldQuota = false;
  let heldGlobal = false;
  let heldBudget = false;
  let denied: string | null = null;
  try {
    if (!(heldQuota = await reserveQuota(admin, ws, now))) denied = "quota";
    else if (!(heldGlobal = await usage.globalReserve(admin, A + L, now, deps.globalCap))) denied = "budget";
    else if (!(heldBudget = await usage.reserve(admin, ws, { apifyUsd: A, llmUsd: L, estimated: est }, now))) denied = "budget";
  } catch {
    denied = "internal";
  }
  const undo = async (usd: number, quota: boolean) => {
    if (usd) await usage.globalAdd(admin, -usd, now).catch(() => null); // iade koşulsuz (tavan üstünde de)
    if (quota) await releaseQuota(admin, ws, now).catch(() => null);
  };
  if (denied) {
    // İstek çıkmadı: ne ayrıldıysa geri al.
    if (heldBudget) await usage.charge(admin, ws, { apifyUsd: -A, llmUsd: -L, estimated: est }, now).catch(() => null);
    await undo(heldGlobal ? A + L : 0, heldQuota);
    return finish({ status: denied === "internal" ? "failed" : "skipped_quota", cached: false, costUsd: 0, error: denied });
  }

  let heldLlm = L; // deftere ayrılmış LLM tutarı
  let tokensUsd = 0;
  let sawTokens = false;
  const refundLlm = async (amount: number) => {
    heldLlm -= amount;
    await usage.charge(admin, ws, { llmUsd: -amount, estimated: est }, now).catch(() => null);
    await undo(amount, false);
  };
  let heldApify = A; // deftere ayrılmış Apify tutarı (aktör 408/429 tekrarı kendi ayırmasıyla artırır)
  const costNow = () => heldApify + heldLlm;
  // Aktör tekrarı ücretli ikinci koşudur: ÖNCE global sigorta + workspace ayırması; biri reddederse tekrar yok.
  const apifyRetry = async (): Promise<boolean> => {
    if (!(await usage.globalReserve(admin, A, now, deps.globalCap))) return false;
    if (!(await usage.reserve(admin, ws, { apifyUsd: A, estimated: est }, now))) {
      await undo(A, false); // istek çıkmadı: global ayırma geri
      return false;
    }
    heldApify += A;
    return true;
  };

  // Tüm ayrılanı geri al (yalnız HİÇBİR istek çıkmadan: kilit kaybı gibi).
  const refundAll = async () => {
    await refundLlm(L);
    await usage.charge(admin, ws, { apifyUsd: -A, estimated: est }, now).catch(() => null);
    await undo(A, true);
  };
  // Gerçek token maliyetine düzeltme: deftere ve global sigortaya (negatif = iade). Başarısız yolda da (ödenmiş ilk çağrı) yazılır.
  // Global yazım koşulsuz (global_spend_add): harcama zaten oldu, tavana yakınken pozitif düzeltme reddedilip yutulmaz.
  const settleTokens = async () => {
    if (!sawTokens) return;
    const delta = tokensUsd - heldLlm;
    await usage.charge(admin, ws, { llmUsd: delta, estimated: est }, now);
    heldLlm = tokensUsd; // deftere yazıldı: tekrar çağrı (dış catch) aynı farkı ikinci kez yazmaz
    if (delta !== 0) await usage.globalAdd(admin, delta, now);
  };

  try {
    purgeOld(admin, now).catch(() => null);
    let dokum: Dokum | null = null; // v2: post_analysis.dokum (kartta değil)
    const card = await withTmpDir(async (dir): Promise<AnalysisCard | string> => {
      if (!(await alive())) {
        await refundAll();
        return "lock_lost";
      }
      let media: MediaResult;
      try {
        media = await mediaSrc.fetchMedia({ shortcode: input.shortcode, bicim: input.bicim }, dir, { beforeRetry: apifyRetry });
      } catch {
        await refundLlm(L); // Apify isteği çıkmış olabilir: A kalır; model isteği çıkmadı
        return "media";
      }
      const facts = factsOf(input, media, modelV);
      if (media.durum === "kismi" || (!media.videoPath && media.imagePaths.length === 0)) {
        await refundLlm(L); // kısmi: model çağrılmaz
        // Geçici sebep (aktör/indirme düştü): iş failed, önbelleğe yazılmaz. Kalıcı sebep (medya yok, çok büyük): kısmi kart.
        if (!PERMANENT_PARTIAL.has(media.reason ?? "")) return "media";
        return validateCard({}, { ...facts, kismi: true }).card;
      }
      let describeIn;
      try {
        if (media.videoPath) {
          const m = await measureLocal(media.videoPath, dir);
          Object.assign(facts, { sure_sn: m.sure_sn, kirpildi: m.kirpildi, en_boy: m.en_boy, kesme_10sn: m.kesme_10sn, sahneler: m.sahneler, sessizlik_oran: m.sessizlik_oran, lufs: m.lufs, renk_gecisleri: m.renk_gecisleri });
          describeIn = { bicim: input.bicim, video480: m.video480, kancaKareleri: m.kancaKareleri, sahneler: m.sahneler, aciklama: input.aciklama, sure_sn: m.sure_sn, ses_var: m.ses_var, shortcode: input.shortcode, fixtureHints: media.fixtureHints };
        } else {
          const m = await measureImages(media.imagePaths, dir);
          facts.en_boy = m.en_boy;
          facts.apify = { ...media.apify, slayt_sayisi: media.apify.slayt_sayisi ?? m.slayt_sayisi };
          describeIn = { bicim: input.bicim, video480: null, kancaKareleri: [], slaytKareleri: m.kareler, sahneler: [], aciklama: input.aciklama, shortcode: input.shortcode, fixtureHints: media.fixtureHints };
        }
      } catch {
        await refundLlm(L); // yerel ölçüm düştü: model isteği çıkmadı
        return "measure";
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!(await alive())) {
          await refundLlm(L); // bu denemenin ayırması; Apify ve önceki çağrı kalır
          return "lock_lost";
        }
        const r = await ai.describeMedia(describeIn);
        // Kaynağın kendi bildirdiği harcama (claude-local: ses dökümü) başarısız denemede de deftere girer.
        if (typeof r.costUsd === "number") {
          sawTokens = true;
          tokensUsd += r.costUsd;
        }
        if (r.ok) {
          if (r.costUsd === undefined && r.usage && (r.usage.inputTokens || r.usage.outputTokens)) {
            sawTokens = true;
            tokensUsd += tokenCost(r.usage);
          }
          try {
            const v = validateCard(r.value, { ...facts, dokum: r.dokum ?? null });
            dokum = v.dokum;
            return v.card;
          } catch {
            // puan/skor anahtarı vb.: geçersiz yanıt sayılır (istek çıkmıştı: ayırma kalır)
          }
        } else if (!r.sent) {
          await refundLlm(L); // YALNIZ bu denemenin ayırması: önceki (ödenmiş) çağrı iade edilmez
          return r.code;
        } else if (r.code !== "invalid") return r.code; // timeout/5xx: ayırma kalır
        if (attempt === 1) return "invalid";
        // Geçersiz yanıt: bir yeniden deneme, kendi ayırmasıyla (alamazsa denenmez).
        if (!(await usage.globalReserve(admin, L, now, deps.globalCap))) return "budget";
        if (!(await usage.reserve(admin, ws, { llmUsd: L, estimated: est }, now))) {
          await undo(L, false);
          return "budget";
        }
        heldLlm += L;
      }
      return "invalid";
    });
    if (card === "lock_lost") {
      await settleTokens().catch(() => null); // önceki denemenin gerçek harcaması deftere (iş yazılmaz: başka işçide)
      return { status: "failed", cached: false, costUsd: costNow(), error: "lock_lost" };
    }
    if (typeof card === "string") {
      await settleTokens().catch(() => null);
      return await finish({ status: "failed", cached: false, costUsd: costNow(), error: card });
    }
    await settleTokens();
    await putCached(admin, key, card, costNow(), now, dokum);
    return await finish({ status: card.durum === "tam" ? "done" : "partial", card, cached: false, costUsd: costNow() });
  } catch {
    // Beklenmedik hata: ayırma kalır (istek çıkmış olabilir), iş başarısız işaretlenir; tekrar denemede yeniden ayırma olmaz.
    // Önceki denemelerin gerçek token harcaması deftere ve global sigortaya düzeltilir (başarısız yoldaki gibi).
    await settleTokens().catch(() => null);
    return finish({ status: "failed", cached: false, costUsd: costNow(), error: "internal" }).catch(() => ({ status: "failed" as const, cached: false, costUsd: costNow(), error: "internal" }));
  }
}
