import {
  GUVEN_PENALTY,
  HOOK_MAX_SECONDS,
  MAX_SCENES,
  SUMMARY_MAX,
  TEXT_MAX,
} from "./config";
import * as S from "./schema";
import type { AnalysisCard, LocalFacts, Sahne, Slayt, ValidationResult } from "./types";
import { Ctx, isRec, round, type Rec } from "./validate-ctx";
import { aciOf, anatomiOf, cleanText, hasExplicitCount, konseptOf, markColorShifts, normalizeDokum, speedOf } from "./card-v2";

export class ForbiddenFieldError extends Error {
  constructor(path: string) {
    super(`Analysis input must not contain score fields (${path})`);
  }
}

function rejectForbidden(x: unknown, path = ""): void {
  if (Array.isArray(x)) x.forEach((v, i) => rejectForbidden(v, `${path}[${i}]`));
  else if (isRec(x)) {
    for (const [k, v] of Object.entries(x)) {
      if (S.FORBIDDEN_KEY.test(k)) throw new ForbiddenFieldError(`${path}.${k}`);
      rejectForbidden(v, `${path}.${k}`);
    }
  }
}

function scenes(c: Ctx, raw: unknown, local: LocalFacts): Sahne[] {
  const list = (Array.isArray(raw) ? raw : []).filter(isRec);
  const bounds = local.sahneler.slice(0, MAX_SCENES);
  const match = Array.isArray(raw) && list.length === bounds.length;
  if (Array.isArray(raw) && !match) c.bad("sahneler: model scene count differs from local, labels dropped");
  return bounds.map((b, i) => {
    const m = match ? list[i] : null;
    return {
      bas_sn: round(b.bas),
      bit_sn: round(b.bit),
      cekim: m ? c.enumOf(m.cekim, S.CEKIM, "sahneler.cekim") : null,
      kamera: m ? c.enumOf(m.kamera, S.KAMERA, "sahneler.kamera") : null,
      gecis: m ? c.enumOf(m.gecis, S.GECIS, "sahneler.gecis", "yok") : null,
      efekt: m ? c.enumArr(m.efekt, S.EFEKT_MODEL, "sahneler.efekt") : [],
      ozet: m ? cleanText(c, m.ozet, SUMMARY_MAX, "sahneler.ozet") : null,
    };
  });
}

function slides(c: Ctx, raw: unknown): Slayt[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRec).map((s, i) => ({
    sira: i + 1,
    tip: c.enumOf(s.tip, S.SLAYT_TIP, "karusel.slaytlar.tip"),
    metin: c.text(s.metin, TEXT_MAX, "karusel.slaytlar.metin"),
    kelime: c.num(s.kelime, "karusel.slaytlar.kelime"),
    ozet: c.text(s.ozet, SUMMARY_MAX, "karusel.slaytlar.ozet"),
  }));
}

function ctas(c: Ctx, raw: unknown, sure: number | null): AnalysisCard["cta"] {
  if (!Array.isArray(raw)) return [];
  const out: AnalysisCard["cta"] = [];
  for (const e of raw.filter(isRec)) {
    const tur = e.tur === undefined || e.tur === null ? null : c.enumOf(e.tur, S.CTA_TUR, "cta.tur", null);
    if (!tur) continue; // sözlük dışı CTA türü atılır ("diger" yok)
    const sn = c.num(e.sn, "cta.sn", 0, sure ?? Infinity);
    out.push({ tur, sn, yer: c.enumOf(e.yer, S.CTA_YER, "cta.yer", null) });
  }
  const sorted = [...out].sort((a, b) => (a.sn ?? 0) - (b.sn ?? 0));
  if (sorted.some((e, i) => e !== out[i])) c.bad("cta: times not ascending, sorted");
  return sorted;
}

export function validateCard(raw: unknown, local: LocalFacts): ValidationResult {
  rejectForbidden(raw);
  const r: Rec = isRec(raw) ? raw : {};
  const c = new Ctx();
  const sure = local.sure_sn;
  const kanca = isRec(r.kanca) ? r.kanca : {};
  const ses = isRec(r.ses) ? r.ses : {};
  const muzik = isRec(ses.muzik) ? ses.muzik : {};
  const yazi = isRec(r.yazi) ? r.yazi : {};
  const yapi = isRec(r.yapi) ? r.yapi : {};
  const bicim = local.bicim ?? c.enumOf(r.bicim, S.BICIM, "bicim") ?? "reels";

  const sahneler = scenes(c, r.sahneler, local);
  markColorShifts(sahneler, local.renk_gecisleri);
  const dokum = normalizeDokum(c, local.dokum, r.dokum, sure);

  // Kanca süresi: min(model, ilk kesme, 3 sn).
  let kancaSn = c.num(kanca.sure_sn, "kanca.sure_sn", 0);
  if (kancaSn !== null && kancaSn > HOOK_MAX_SECONDS) {
    c.bad("kanca.sure_sn: over 3 s, clamped");
    kancaSn = HOOK_MAX_SECONDS;
  }
  const ilkKesme = sahneler.length > 1 ? sahneler[0].bit_sn : null;
  if (kancaSn !== null && ilkKesme !== null) kancaSn = Math.min(kancaSn, ilkKesme);

  const hiz = speedOf(dokum, sure, c.num(ses.kel_dk, "ses.kel_dk", 0, 400));
  // Madde sayısı: reels'te yalnız dökümde açık sayım/numaralandırma varsa (modelin tahmini sayısı tutulmaz); karuselde model.
  const maddeRaw = c.num(yapi.madde_sayisi, "yapi.madde_sayisi", 0, 100);
  const madde = bicim === "carousel" || hasExplicitCount(dokum) ? maddeRaw : null;
  const aciklama = local.aciklama ?? "";
  const risk = c.enumArr(r.risk, S.RISK, "risk");
  for (const k of S.RISK) if (aciklama && S.RISK_REGEX[k].test(aciklama) && !risk.includes(k)) risk.push(k);

  const ap = local.apify ?? {};
  const karusel =
    bicim === "carousel"
      ? (() => {
          const k = isRec(r.karusel) ? r.karusel : {};
          return {
            slayt_sayisi: ap.slayt_sayisi ?? null,
            kaydir_isareti: c.bool(k.kaydir_isareti),
            slaytlar: slides(c, k.slaytlar),
          };
        })()
      : null;

  const cta = ctas(c, r.cta, sure);
  const card: AnalysisCard = {
    v: S.CARD_VERSION,
    prompt_v: local.prompt_v ?? 1,
    model: local.model ?? (typeof r.model === "string" ? r.model : ""),
    durum: local.kismi ? "kismi" : "tam",
    bicim,
    shortcode: local.shortcode ?? (typeof r.shortcode === "string" ? r.shortcode : ""),
    guven: 1,
    sure_sn: sure,
    kirpildi: local.kirpildi ?? false,
    en_boy: local.en_boy,
    kesme_10sn: local.kesme_10sn,
    kanca: {
      sure_sn: kancaSn === null ? null : round(kancaSn),
      gorunen: cleanText(c, kanca.gorunen, TEXT_MAX, "kanca.gorunen"),
      soylenen: c.text(kanca.soylenen, TEXT_MAX, "kanca.soylenen"),
      ekran_yazisi: c.text(kanca.ekran_yazisi, TEXT_MAX, "kanca.ekran_yazisi"),
      tip: c.enumOf(kanca.tip, S.HOOK_TIP, "kanca.tip"),
      ilk_kare: c.enumOf(kanca.ilk_kare, S.ILK_KARE, "kanca.ilk_kare", null),
    },
    sahneler,
    ses: {
      konusan_var: c.bool(ses.konusan_var),
      ses_tipi: c.enumOf(ses.ses_tipi, S.SES_TIPI, "ses.ses_tipi", "belirsiz"),
      kel_dk: hiz.kel_dk,
      hece_dk: hiz.hece_dk,
      hiz: hiz.hiz,
      sessizlik_oran: local.sessizlik_oran,
      lufs: local.lufs,
      muzik: {
        var: c.bool(muzik.var),
        tur: c.enumOf(muzik.tur, S.MUZIK_TUR, "ses.muzik.tur"),
        trend: ap.uses_original_audio === undefined || ap.uses_original_audio === null ? null : !ap.uses_original_audio,
        audio_id: ap.audio_id ?? null,
      },
      efektler: c.enumArr(ses.efektler, S.SES_EFEKT, "ses.efektler"),
    },
    yazi: {
      var: c.bool(yazi.var),
      oran: c.num(yazi.oran, "yazi.oran", 0, 1),
      stil: c.enumOf(yazi.stil, S.YAZI_STIL, "yazi.stil"),
      konum: c.enumOf(yazi.konum, S.YAZI_KONUM, "yazi.konum", null),
      altyazi: c.enumOf(yazi.altyazi, S.ALTYAZI, "yazi.altyazi", "yok"),
    },
    yapi: {
      sablon: c.enumOf(yapi.sablon, S.SABLON, "yapi.sablon"),
      madde_sayisi: madde,
      dongu: c.bool(yapi.dongu),
    },
    cta,
    aciklama_cta: ap.aciklama_cta ?? null,
    karusel,
    risk,
    kaynak: {},
    aci: aciOf(c, r.aci),
    konsept: konseptOf(c, r.konsept),
    anatomi: anatomiOf(c, r.anatomi, sure, sahneler, dokum, cta),
  };

  // Çapraz kontrol: konuşan var ama yerel ses neredeyse hep sessiz → ihlal (alan korunur).
  if (card.ses.konusan_var && card.ses.sessizlik_oran !== null && card.ses.sessizlik_oran > 0.95) {
    c.bad("ses.konusan_var: contradicts local silence");
  }

  card.kaynak = Object.fromEntries(Object.entries(S.KAYNAK_ALANLARI));
  // Döküm modelden (Gemini) geldiyse dökümden türeyenler model gözlemidir.
  if (dokum?.kaynak === "model") Object.assign(card.kaynak, { dokum: "M", "ses.kel_dk": "M", "ses.hece_dk": "M" });
  else if (!dokum) card.kaynak["ses.kel_dk"] = "M";
  card.guven = round(Math.max(0, 1 - c.ihlaller.length * GUVEN_PENALTY), 2);
  return { card, guven: card.guven, ihlaller: c.ihlaller, dokum };
}
