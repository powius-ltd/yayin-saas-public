import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { cleanText, satisSure, hasExplicitCount, markColorShifts, speedOf, syllables } from "../card-v2";
import { detectColorShifts, measureColorShifts, parseSaturation } from "../color";
import { FFMPEG, run } from "../ffmpeg";
import { PROMPT_V, jsonSchema, responseSchema } from "../prompt";
import * as S from "../schema";
import type { AnalysisCard, Dokum, LocalFacts } from "../types";
import { ForbiddenFieldError, validateCard } from "../validate";
import { Ctx } from "../validate-ctx";

const dk = (metin: string[], dil: string | null = "tur"): Dokum => ({ dil, kaynak: "stt", segmentler: metin.map((m, i) => ({ bas: i * 5, bit: i * 5 + 4.5, metin: m })) });

const local: LocalFacts = {
  bicim: "reels", shortcode: "DgL", model: "m", sure_sn: 34, en_boy: "9:16", kesme_10sn: 0.3,
  sahneler: [{ bas: 0, bit: 29.2 }, { bas: 29.2, bit: 34 }], sessizlik_oran: 0.1, lufs: -14,
  renk_gecisleri: [1.1],
  dokum: { dil: "tur", kaynak: "stt", segmentler: [{ bas: 0, bit: 2.4, metin: "Kimseye hakkından fazlasını verme." }, { bas: 2.6, bit: 14.1, metin: "Çünkü fazlasını verdiğinde karşılık beklemeye başlarsın." }, { bas: 14.3, bit: 28.9, metin: "Bunu kitabımda anlattım." }] },
};

const model = () => ({
  kanca: { sure_sn: 2.4, gorunen: "Bel plan, kameraya dönük, dış mekân, sakallı adam", soylenen: "Kimseye hakkından fazlasını verme.", ekran_yazisi: "Kimseye hakkından fazlasını verme.", tip: "zit_gorus", ilk_kare: "yuz" },
  sahneler: [
    { cekim: "yuz_konusma", kamera: "sabit", gecis: "kesme", efekt: ["renk_gecisi"], ozet: "Konuşma" },
    { cekim: "urun", kamera: "sabit", gecis: "kesme", efekt: [], ozet: "Kitap kapağı" },
  ],
  ses: { konusan_var: true, ses_tipi: "erkek", kel_dk: 106, muzik: { var: null, tur: null }, efektler: [] },
  yazi: { var: true, oran: 0.3, stil: "kutulu_kalin", konum: "alt", altyazi: "vurgulu_kelime" },
  yapi: { sablon: "diger", madde_sayisi: 5, dongu: false },
  cta: [{ tur: "urun_gosterimi", sn: 29.2, yer: "ekran" }],
  risk: [],
  aci: "Ters öğüt: 'iyilik yap' beklentisini 'kimseye hakkından fazlasını verme' ile bozuyor; fazla verip karşılık alamamanın kırgınlığına dokunuyor.",
  konsept: "Kitaptaki bir fikri 30 sn'lik öğüde çevirip sonunda kitabı gösteriyor; içerik ürünün kendisi.",
  anatomi: { bolumler: [
    { bas_sn: 0, bit_sn: 2.5, rol: "kanca", is: "Ters öğüdü söylüyor" },
    { bas_sn: 2.5, bit_sn: 14, rol: "govde", is: "Gerekçeyi açıyor" },
    { bas_sn: 14, bit_sn: 29, rol: "kapanis", is: "Kitaba bağlıyor" },
    { bas_sn: 29, bit_sn: 34, rol: "cta", is: "Kitap kapağı, satış sözü yok" },
  ] },
});

describe("kart v2: validateCard", () => {
  it("açı, konsept, anatomi (sınırlar yerele oturur, oranlar süreden), urun_gosterimi, döküm, renk geçişi", () => {
    const r = validateCard(model(), local);
    const c = r.card;
    expect(c.v).toBe(2);
    expect(c.aci).toMatch(/^Ters öğüt/);
    expect(c.konsept).toMatch(/ürünün kendisi/);
    expect(c.cta).toEqual([{ tur: "urun_gosterimi", sn: 29.2, yer: "ekran" }]);
    const b = c.anatomi!.bolumler;
    expect(b.map((x) => x.rol)).toEqual(["kanca", "govde", "kapanis", "cta"]);
    expect(b.map((x) => [x.bas_sn, x.bit_sn])).toEqual([[0, 2.4], [2.4, 14.1], [14.1, 28.9], [28.9, 34]]);
    expect(c.anatomi!.satis_oran).toBe(0.15); // 5,1 / 34
    expect(c.anatomi!.deger_oran).toBe(0.85);
    expect(r.dokum?.segmentler).toHaveLength(3);
    // renk_gecisi yalnız yerel ölçümden; model yazdıysa sözlük dışı sayılır
    expect(c.sahneler[0].efekt).toEqual(["renk_gecisi"]);
    expect(c.sahneler[1].efekt).toEqual([]);
    expect(r.ihlaller).toContain("sahneler.efekt: out-of-dictionary value");
    expect(c.kaynak["sahneler.efekt.renk_gecisi"]).toBe("Y");
    expect(c.kaynak.dokum).toBe("Y");
  });

  it("görünüş ve değer yargısı parçaları atılır; çekim biçimi kalır", () => {
    const m = model();
    m.aci = "Ters öğüt kuruyor, viral olur.";
    const r = validateCard(m, local);
    expect(r.card.kanca.gorunen).toBe("Bel plan, kameraya dönük, dış mekân");
    expect(r.card.aci).toBe("Ters öğüt kuruyor");
    expect(r.ihlaller).toEqual(expect.arrayContaining(["kanca.gorunen: appearance phrase dropped", "aci: verdict phrase dropped"]));
  });

  it("madde_sayisi: açık sayım yoksa null; varsa modelinki", () => {
    expect(validateCard(model(), local).card.yapi.madde_sayisi).toBeNull();
    const sayim = { ...local, dokum: dk(["Başarılı insanların üç alışkanlığı var.", "Birincisi erken kalkmak.", "İkincisi okumak."]) };
    const m = model();
    m.yapi.madde_sayisi = 3;
    expect(validateCard(m, sayim).card.yapi.madde_sayisi).toBe(3);
    expect(validateCard(m, { ...local, dokum: null }).card.yapi.madde_sayisi).toBeNull();
  });

  it("Türkçe hız: hece/dk, 82-106 kel/dk aralığı orta; İngilizce eşik ayrı", () => {
    const r = validateCard(model(), local);
    expect(r.card.ses.hece_dk).toBeGreaterThan(0);
    for (const kel of [82, 94, 106]) expect(speedOf({ dil: "tur", kaynak: "stt", segmentler: [] }, 30, kel).hiz).toBe("orta");
    expect(speedOf(null, 30, 150).hiz).toBe("orta");
    expect(speedOf(null, 30, 100).hiz).toBe("yavas");
    expect(syllables("Kimseye hakkından")).toBe(6);
    // 20 sn'de ~60 hece = 180 hece/dk → orta sınırı
    const d = dk(["Kimseye hakkından fazlasını verme çünkü karşılık beklemeye başlarsın ve kırılırsın sonunda yine de"]);
    const s = speedOf(d, 10, null);
    expect(s.hece_dk).toBe(syllables(d.segmentler[0].metin) * 6);
    expect(s.hiz).toBe(s.hece_dk! > 300 ? "hizli" : s.hece_dk! < 180 ? "yavas" : "orta");
  });

  it("v1 kart okunur kalır (v2 alanları yok); eski sözlükle doğrulanan kart da geçerli", () => {
    const v1: AnalysisCard = { v: 1, prompt_v: 1, model: "m", durum: "tam", bicim: "reels", shortcode: "x", guven: 1, sure_sn: 10, kirpildi: false, en_boy: "9:16", kesme_10sn: 1, kanca: { sure_sn: 1, gorunen: null, soylenen: null, ekran_yazisi: null, tip: "soru", ilk_kare: "yuz" }, sahneler: [], ses: { konusan_var: true, ses_tipi: "erkek", kel_dk: 90, hiz: "yavas", sessizlik_oran: 0, lufs: -14, muzik: { var: null, tur: null, trend: null, audio_id: null }, efektler: [] }, yazi: { var: false, oran: null, stil: null, konum: null, altyazi: "yok" }, yapi: { sablon: null, madde_sayisi: null, dongu: null }, cta: [], aciklama_cta: null, karusel: null, risk: [], kaynak: {} };
    expect(v1.aci).toBeUndefined();
    expect(v1.anatomi ?? null).toBeNull();
    const r = validateCard({}, { ...local, dokum: null, renk_gecisleri: [] });
    expect(r.card.anatomi).toBeNull();
    expect(r.card.aci).toBeNull();
    expect(r.dokum).toBeNull();
  });

  it("döküm modelden (Gemini) gelirse kaynağı M; bozuk segment atılır", () => {
    const m = { ...model(), dokum: { dil: "tr", segmentler: [{ bas: 0, bit: 2, metin: "Merhaba." }, { bas: 5, bit: 3, metin: "bozuk" }] } };
    const r = validateCard(m, { ...local, dokum: null });
    expect(r.dokum).toEqual({ dil: "tr", kaynak: "model", segmentler: [{ bas: 0, bit: 2, metin: "Merhaba." }] });
    expect(r.card.kaynak.dokum).toBe("M");
  });

  it("anatomi: sözlük dışı rol atılır, çakışma düzelir, puan anahtarı reddedilir", () => {
    const m = model();
    m.anatomi.bolumler = [{ bas_sn: 0, bit_sn: 10, rol: "kanca", is: "a" }, { bas_sn: 8, bit_sn: 20, rol: "govde", is: "b" }, { bas_sn: 20, bit_sn: 30, rol: "reklam", is: "c" }];
    const r = validateCard(m, local);
    expect(r.card.anatomi!.bolumler.map((b) => [b.rol, b.bas_sn])).toEqual([["kanca", 0], ["govde", 10]]);
    expect(() => validateCard({ ...model(), anatomi: { bolumler: [], kanca_puani: 9 } }, local)).toThrow(ForbiddenFieldError);
  });
});

describe("açık sayım ve metin koruyucu", () => {
  it("sayım kalıpları", () => {
    expect(hasExplicitCount(dk(["Size 5 adım anlatacağım."]))).toBe(true);
    expect(hasExplicitCount(dk(["Birincisi sabır, ikincisi emek."]))).toBe(true);
    expect(hasExplicitCount(dk(["Allah'a güven, olmuyor deme, bir gün olacak."]))).toBe(false);
    expect(hasExplicitCount(null)).toBe(false);
  });
  it("saçma ≠ saç; etkili iletişim değer yargısı değil", () => {
    const c = new Ctx();
    expect(cleanText(c, "Saçma bir fikri reddediyor, etkili iletişimi anlatıyor", 200, "x")).toBe("Saçma bir fikri reddediyor, etkili iletişimi anlatıyor");
    expect(c.ihlaller).toEqual([]);
  });
});

describe("renk geçişi (doygunluk)", () => {
  const smp = (vals: number[]) => vals.map((sat, i) => ({ t: i * 0.25, sat }));
  it("gri → renkli bir geçiş; gürültü ve tek örnek geçiş sayılmaz; ters yön sayılmaz", () => {
    expect(detectColorShifts(smp([0, 0, 1, 0, 30, 32, 31]))).toEqual([0.88]);
    expect(detectColorShifts(smp([0, 0, 0, 30, 0, 0]))).toEqual([]);
    expect(detectColorShifts(smp([30, 30, 30, 30]))).toEqual([]);
    expect(detectColorShifts(smp([30, 30, 2, 1, 1]))).toEqual([]); // ters yön (renkli → koyu) sayılmaz: deneme 2'de ürün kapağına kesmeydi
  });
  it("gerçek veri (canlı deneme 2, DgQQJ1BItzo ilk 3 sn): soluk renkli çekime (SATAVG ~11) geçiş yakalanır", () => {
    const real = [1.2, 1.2, 1.2, 1.2, 1.2, 6.4, 11.1, 11.8, 11.8, 11.6, 11.6, 11.7, 11.9];
    expect(detectColorShifts(smp(real))).toEqual([1.25]);
  });
  it("sahne kesmesine yakın geçiş efekt değildir", () => {
    const sahne = (bas: number, bit: number) => ({ bas_sn: bas, bit_sn: bit, cekim: null, kamera: null, gecis: null, efekt: [] as never[], ozet: null });
    const list = [sahne(0, 29.2), sahne(29.2, 34)];
    markColorShifts(list, [1.4, 29.4]);
    expect(list.map((x) => x.efekt)).toEqual([["renk_gecisi"], []]);
  });
  it("ffmpeg çıktısı ayrıştırılır", () => {
    const err = "[x] frame:0 pts:0 pts_time:0\n[x] lavfi.signalstats.SATAVG=0.5\n[x] frame:1 pts:1 pts_time:0.25\n[x] lavfi.signalstats.SATAVG=31.2\n";
    expect(parseSaturation(err)).toEqual([{ t: 0, sat: 0.5 }, { t: 0.25, sat: 31.2 }]);
  });
  let dir = "";
  afterAll(async () => dir && rm(dir, { recursive: true, force: true }));
  it("gerçek ffmpeg: tek çekimde siyah-beyazdan renkliye geçiş ölçülür", async () => {
    dir = await mkdtemp(join(tmpdir(), "renk-"));
    const v = join(dir, "sb.mp4");
    await run(FFMPEG, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=270x480:r=25:d=4,hue=s='if(lt(t,1.5),0,1)'", "-pix_fmt", "yuv420p", "-c:v", "libx264", v], 60_000);
    const t = await measureColorShifts(v);
    expect(t).toHaveLength(1);
    expect(t[0]).toBeGreaterThan(1.2);
    expect(t[0]).toBeLessThan(1.8);
  }, 60_000);
});

describe("istem v2", () => {
  it("PROMPT_V 2; şema yeni alanları taşır, renk_gecisi model sözlüğünde yok, puan alanı yok", () => {
    expect(PROMPT_V).toBe(2);
    expect(S.CARD_VERSION).toBe(2);
    const js = JSON.stringify(jsonSchema("reels"));
    for (const k of ["aci", "konsept", "anatomi", "bolumler", "urun_gosterimi", "kapanis"]) expect(js).toContain(`"${k}"`);
    expect(js).not.toContain("renk_gecisi");
    expect(js).not.toContain('"dokum"');
    expect(JSON.stringify(responseSchema("reels", { dokum: true }))).toContain('"dokum"');
    expect(S.FORBIDDEN_KEY.test(js)).toBe(false);
  });
});

describe("kart v2: satış kuralı (satisSure)", () => {
  const bol = (bas_sn: number, bit_sn: number, rol: "kanca" | "govde" | "kanit" | "kapanis" | "cta") => ({ bas_sn, bit_sn, rol, is: null });
  const sah = [{ bas_sn: 0, bit_sn: 29.2, cekim: "yuz_konusma" as const }, { bas_sn: 29.2, bit_sn: 34, cekim: "urun" as const }];
  it("cta rolü tamamen satış; kanıt, kapanış, gövde ürün sahnesine değmedikçe 0", () => {
    expect(satisSure(bol(30, 34, "cta"), [], [])).toBe(4);
    expect(satisSure(bol(14, 29.2, "kapanis"), sah, [])).toBe(0);
    expect(satisSure(bol(5, 20, "kanit"), sah, [])).toBe(0);
  });
  it("uzun gövde ürün sahnesine 1 sn değerse yalnız 1 sn satış", () => {
    expect(satisSure(bol(2, 30.2, "govde"), sah, [])).toBeCloseTo(1, 5);
  });
  it("urun_gosterimi CTA'sının düştüğü sahne ürün sayılır (kesişim); zamansız CTA sayılmaz", () => {
    const yuz = [{ bas_sn: 0, bit_sn: 20, cekim: "yuz_konusma" as const }, { bas_sn: 20, bit_sn: 34, cekim: "yuz_konusma" as const }];
    expect(satisSure(bol(25, 34, "kapanis"), yuz, [{ tur: "urun_gosterimi", sn: 29.2, yer: "ekran" }])).toBe(9);
    expect(satisSure(bol(25, 34, "kapanis"), yuz, [{ tur: "urun_gosterimi", sn: null, yer: "ekran" }])).toBe(0);
  });
  it("DgLHXrsoHmQ: 29,2-34 sn ürün → satış ≈ 0,14", () => {
    const r = validateCard({ ...model(), anatomi: { bolumler: [
      { bas_sn: 0, bit_sn: 2.4, rol: "kanca", is: "x" }, { bas_sn: 2.4, bit_sn: 29.2, rol: "govde", is: "y" }, { bas_sn: 29.2, bit_sn: 34, rol: "kapanis", is: "z" },
    ] } }, local);
    expect(r.card.anatomi!.satis_oran).toBe(0.14);
    expect(r.card.anatomi!.deger_oran).toBe(0.86);
  });
});
