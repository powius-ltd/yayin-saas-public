import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { messagesFor } from "@/i18n/messages";
import * as S from "@/lib/analysis/schema";
import { patternTable } from "@/lib/analysis/frequency";

const root = join(__dirname, "../../../..");
const tr = messagesFor("tr") as unknown as Dict;
const en = messagesFor("en") as unknown as Dict;
type Dict = Record<string, unknown>;
const get = (o: Dict, path: string) => path.split(".").reduce<unknown>((a, k) => (a && typeof a === "object" ? (a as Dict)[k] : undefined), o);

// Kartta ve tabloda gösterilen her sözlük değerinin iki dilde etiketi var.
const ENUMS: Record<string, readonly string[]> = {
  bicim: S.BICIM, kanca_tip: S.HOOK_TIP, ilk_kare: S.ILK_KARE, cekim: S.CEKIM, kamera: S.KAMERA, gecis: S.GECIS, efekt: S.EFEKT,
  ses_tipi: S.SES_TIPI, ses_hiz: S.HIZ, muzik_tur: S.MUZIK_TUR, ses_efekt: S.SES_EFEKT, yazi_stil: S.YAZI_STIL, yazi_konum: S.YAZI_KONUM,
  altyazi: S.ALTYAZI, yapi_sablon: S.SABLON, cta_tur: S.CTA_TUR, cta_yer: S.CTA_YER, slayt_tip: S.SLAYT_TIP, rol: S.ANATOMI_ROL, risk: S.RISK,
};

describe("video analizi arayüzü: metinler", () => {
  it("her sözlük değerinin tr/en etiketi var", () => {
    for (const [group, values] of Object.entries(ENUMS))
      for (const v of values) {
        expect(get(tr, `analysis.enum.${group}.${v}`), `tr ${group}.${v}`).toBeTruthy();
        expect(get(en, `analysis.enum.${group}.${v}`), `en ${group}.${v}`).toBeTruthy();
      }
  });

  it("tablo öğelerinin (frequency.ts) etiketi var", () => {
    const oge = ["kanca_tip", "ilk_kare", "yapi_sablon", "cta_tur", "yazi_stil", "altyazi", "muzik_tur", "ses_tipi", "ses_hiz", "kaydir_isareti", "yapi_dongu", "risk"];
    for (const o of oge) {
      expect(get(tr, `analysis.pattern.oge.${o}`)).toBeTruthy();
      expect(get(en, `analysis.pattern.oge.${o}`)).toBeTruthy();
    }
    expect(patternTable([], { bicim: "reels" })).toEqual([]);
  });

  it("durum ve hata kodlarının iki dilde metni var", () => {
    for (const s of ["queued", "running", "done", "partial", "failed", "skipped_quota"]) expect(get(tr, `analysis.status.${s}`) && get(en, `analysis.status.${s}`)).toBeTruthy();
    for (const e of ["auth", "daily", "not_found", "unsupported", "no_shortcode", "failed"]) expect(get(tr, `analysis.errors.${e}`) && get(en, `analysis.errors.${e}`)).toBeTruthy();
  });

  it("puan/tahmin/değer yargısı metni yok (yalnız 'puan değil' uyarısı)", () => {
    for (const d of [tr, en]) {
      const all = JSON.stringify((d as Dict).analysis).replace(/(puan ya da tahmin değil|not a score or a prediction)/gi, "");
      expect(all).not.toMatch(/\b(puan|skor|score|tahmin|predict\w*|viral|tutacak|iyi kanca|good hook)\b/i);
    }
  });
});

describe("video analizi arayüzü: stil", () => {
  it("analysis.css ve bileşenlerde sabit renk yok (yalnız belirteç)", () => {
    const files = ["src/styles/analysis.css", ...["AnalysisContext", "AnalyzeButton", "AnatomyStrip", "CardSections", "MetricStrip", "PatternTable", "VideoCard", "parts"].map((f) => `src/components/analysis/${f}.tsx`)];
    for (const f of files) {
      const src = readFileSync(join(root, f), "utf8");
      expect(src, f).not.toMatch(/#[0-9a-f]{3,8}\b|\b(oklch|rgba?|hsla?)\(|(?<![\w-])(white|black)(?![\w-])/i);
    }
  });

  it("kullanılan rol belirteçleri tokens.css'te tanımlı", () => {
    const tokens = readFileSync(join(root, "src/styles/tokens.css"), "utf8");
    const css = readFileSync(join(root, "src/styles/analysis.css"), "utf8");
    for (const v of new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))) expect(tokens, v).toContain(`${v}:`);
  });
});
