import { describe, expect, it } from "vitest";
import { ForbiddenFieldError, validateCard } from "../validate";
import type { LocalFacts } from "../types";

const local: LocalFacts = {
  bicim: "reels",
  shortcode: "ABC123",
  model: "m",
  sure_sn: 12,
  en_boy: "9:16",
  kesme_10sn: 3.3,
  sahneler: [
    { bas: 0, bit: 1.2 },
    { bas: 1.2, bit: 2.8 },
    { bas: 2.8, bit: 12 },
  ],
  sessizlik_oran: 0.1,
  lufs: -16,
};

const sahne = { cekim: "yuz_konusma", kamera: "sabit", gecis: "kesme", efekt: ["emoji"], ozet: "Kisi konusuyor" };
const valid = () => ({
  kanca: { sure_sn: 1.2, gorunen: "Kisi kameraya bakiyor", soylenen: "Bunu biliyor muydun?", ekran_yazisi: "BILIYOR MUYDUN", tip: "soru", ilk_kare: "yuz" },
  sahneler: [sahne, sahne, sahne],
  ses: { konusan_var: true, ses_tipi: "kadin", kel_dk: 150, muzik: { var: true, tur: "lofi" }, efektler: ["pop"] },
  yazi: { var: true, oran: 0.4, stil: "kutulu_kalin", konum: "alt", altyazi: "vurgulu_kelime" },
  yapi: { sablon: "liste", madde_sayisi: 3, dongu: false },
  cta: [{ tur: "kaydet", sn: 10, yer: "soz" }],
  risk: [],
});

describe("validateCard", () => {
  it("geçerli örnek aynen, ihlal yok", () => {
    const r = validateCard(valid(), local);
    expect(r.ihlaller).toEqual([]);
    expect(r.guven).toBe(1);
    expect(r.card.kanca.tip).toBe("soru");
    expect(r.card.sahneler).toHaveLength(3);
    expect(r.card.sahneler[1].cekim).toBe("yuz_konusma");
    expect(r.card.ses.hiz).toBe("orta");
    expect(r.card.sahneler[0].bit_sn).toBe(1.2);
  });

  it("bozuk enum diger olur, guven -0,1", () => {
    const raw = valid();
    raw.kanca.tip = "uydurma";
    const r = validateCard(raw, local);
    expect(r.card.kanca.tip).toBe("diger");
    expect(r.guven).toBe(0.9);
    expect(r.ihlaller).toHaveLength(1);
  });

  it("140 kr metin 120'ye kırpılır", () => {
    const raw = valid();
    raw.kanca.soylenen = "a".repeat(140);
    const r = validateCard(raw, local);
    expect(r.card.kanca.soylenen).toHaveLength(120);
    expect(r.ihlaller.length).toBe(1);
  });

  it("sahne sayısı uyuşmazsa etiketler null, zamanlar yerel", () => {
    const raw = valid();
    raw.sahneler = [sahne, sahne];
    const r = validateCard(raw, local);
    expect(r.card.sahneler).toHaveLength(3);
    expect(r.card.sahneler.every((s) => s.cekim === null && s.ozet === null)).toBe(true);
    expect(r.card.sahneler[2].bit_sn).toBe(12);
    expect(r.guven).toBeLessThan(1);
  });

  it("kanca 3 sn üstü kırpılır ve ilk kesmeyi geçmez", () => {
    const raw = valid();
    raw.kanca.sure_sn = 9;
    const r = validateCard(raw, local);
    expect(r.card.kanca.sure_sn).toBe(1.2);
    expect(r.guven).toBe(0.9);
  });

  it("yerel ölçü modelin alanını ezer; hız türetilir", () => {
    const raw = { ...valid(), sure_sn: 99, ses: { ...valid().ses, kel_dk: 180, lufs: 0 } };
    const r = validateCard(raw, local);
    expect(r.card.sure_sn).toBe(12);
    expect(r.card.ses.lufs).toBe(-16);
    expect(r.card.ses.hiz).toBe("hizli");
  });

  it("puan/skor anahtarlı girdi reddedilir", () => {
    expect(() => validateCard({ ...valid(), kreatif_puani: 80 }, local)).toThrow(ForbiddenFieldError);
    expect(() => validateCard({ ...valid(), kanca: { ...valid().kanca, hook_skoru: 1 } }, local)).toThrow(ForbiddenFieldError);
  });

  it("açıklama regex'i risk ekler; CTA zaman sırası düzelir", () => {
    const raw = valid();
    raw.cta = [
      { tur: "kaydet", sn: 10, yer: "soz" },
      { tur: "dm", sn: 4, yer: "ekran" },
    ];
    const r = validateCard(raw, { ...local, aciklama: "Önce sonra farkı! %30 indirim" });
    expect(r.card.risk).toEqual(expect.arrayContaining(["once_sonra", "indirim"]));
    expect(r.card.cta.map((c) => c.tur)).toEqual(["dm", "kaydet"]);
  });

  it("boş model çıktısında da tutarlı kart verir", () => {
    const r = validateCard({}, { ...local, sahneler: [] });
    expect(r.card.sahneler).toEqual([]);
    expect(r.card.kanca.tip).toBeNull();
    expect(r.guven).toBe(1);
  });
});
