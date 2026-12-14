import type { SupabaseClient } from "@supabase/supabase-js";
import { COST_REEL_USD, USAGE_CAP_USD, usage } from "@/lib/billing/usage";
import { apifyReels, pickReels, reelRequestSize, shortCodeOf, type ReelSource } from "./reels";
import { fixtureReels } from "./reels-fixture";
import { CompetitorFetchError, type FetchErrorCode, type V2Post } from "./types";

// COMPETITOR_SOURCE=apify → gerçek reel aktörü; diğerleri fixture (profil kaynağıyla aynı kural, cache.getProfileSource).
export function getReelSource(): ReelSource {
  return process.env.COMPETITOR_SOURCE === "apify" ? apifyReels : fixtureReels;
}

// Reels izlenme zenginleştirmesi (yalnız onaylı rakip; keşif adayında çağrılmaz). Ücretli çağrıdır: önce global sigorta, sonra
// workspace ayırması (aylık tavan — izlemede de; profil izlemesinin 3× sert tavanı burada geçmez). Hiç fırlatmaz: başarısızlıkta
// profil verisi yine kaydedilir, views null kalır, kod döner + uyarı loglanır (çağıran runs özetine yazar).
export type EnrichOutcome = { ok: true; matched: number; costUsd: number } | { ok: false; code: FetchErrorCode };
type Input = {
  ws: string;
  username: string;
  posts: V2Post[]; // eşleşenlerin views alanı yerinde güncellenir
  k: number;
  source: ReelSource;
  estimated: boolean;
  now?: Date;
  globalDailyCap?: number;
};

export async function enrichReels(admin: SupabaseClient, inp: Input): Promise<EnrichOutcome> {
  const byCode = new Map<string, V2Post>();
  for (const p of inp.posts) {
    const code = p.format === "reels" ? shortCodeOf(p.permalink) : null;
    if (code) byCode.set(code, p);
  }
  if (!byCode.size) return { ok: true, matched: 0, costUsd: 0 }; // Reels yok: ücretli çağrı da yok

  const now = inp.now ?? new Date();
  const n = reelRequestSize(inp.k);
  const costUsd = n * COST_REEL_USD;
  const hold = async (): Promise<boolean> => {
    if (!(await usage.globalReserve(admin, costUsd, now, inp.globalDailyCap))) return false;
    if (await usage.reserve(admin, inp.ws, { apifyUsd: costUsd, estimated: inp.estimated }, now, USAGE_CAP_USD)) return true;
    await usage.globalAdd(admin, -costUsd, now).catch(() => null); // istek çıkmadı: global ayırma geri
    return false;
  };

  try {
    if (!(await hold())) throw new CompetitorFetchError("budget", "Monthly data budget reached");
    let items: unknown[];
    try {
      // 408/429 tekrarı ücretli ikinci koşudur: yalnız kendi ayırmasını alırsa.
      items = await inp.source.fetchReels(inp.username, n, { beforeRetry: hold });
    } catch (e) {
      // İade YALNIZ istek hiç çıkmadıysa; timeout/5xx'te aktör çalışmış olabilir, harcanmış sayılır.
      if (e instanceof CompetitorFetchError && e.notSent) {
        await usage.charge(admin, inp.ws, { apifyUsd: -costUsd, estimated: inp.estimated }, now).catch(() => null);
        await usage.globalAdd(admin, -costUsd, now).catch(() => null);
      }
      throw e;
    }

    // Sabitler "son K" dışında seçilir; eşleşirlerse izlenme kaydı yine alırlar (skorlama değişmez).
    const { latest, pinned } = pickReels(items, inp.k);
    const hits = [...latest, ...pinned].flatMap((r) => {
      const p = byCode.get(r.shortCode);
      return p ? [{ p, views: r.views }] : [];
    });
    const results = await Promise.all(hits.map(({ p, views }) => admin.from("ig_posts").update({ views }).eq("external_id", p.externalId)));
    if (results.some((r) => r.error)) throw new CompetitorFetchError("failed", "Could not save views");
    for (const { p, views } of hits) p.views = views;
    return { ok: true, matched: hits.length, costUsd };
  } catch (e) {
    const code: FetchErrorCode = e instanceof CompetitorFetchError ? e.code : "failed";
    console.warn(`reel_enrich failed for @${inp.username}:`, code);
    return { ok: false, code };
  }
}
