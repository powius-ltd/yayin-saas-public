import { describe, expect, it } from "vitest";
import { patternTable } from "../frequency";
import type { AnalysisCard } from "../types";

function card(i: number, o: Partial<{ tip: string; sure: number; sablon: string; risk: string[]; bicim: "reels" | "carousel"; durum: "tam" | "kismi"; cta: { tur: string; sn: number }[] }> = {}): AnalysisCard {
  return {
    v: 1, prompt_v: 1, model: "m", durum: o.durum ?? "tam", bicim: o.bicim ?? "reels", shortcode: `s${i}`, guven: 1, sure_sn: 20, kirpildi: false, en_boy: "9:16", kesme_10sn: 3,
    kanca: { sure_sn: o.sure ?? 2, gorunen: null, soylenen: null, ekran_yazisi: null, tip: (o.tip ?? "demo") as never, ilk_kare: null },
    sahneler: [],
    ses: { konusan_var: null, ses_tipi: null, kel_dk: null, hiz: null, sessizlik_oran: null, lufs: null, muzik: { var: null, tur: null, trend: null, audio_id: null }, efektler: [] },
    yazi: { var: null, oran: null, stil: null, konum: null, altyazi: null },
    yapi: { sablon: (o.sablon ?? null) as never, madde_sayisi: null, dongu: null },
    cta: (o.cta ?? []) as never, aciklama_cta: null, karusel: null, risk: (o.risk ?? []) as never, kaynak: {},
  };
}

describe("patternTable", () => {
  it("8 kartta 6 soru kancası: k=6, n=8, ort. kanca sn doğru", () => {
    const sures = [2, 2, 2, 2, 2, 2.6];
    const cards = [...sures.map((s, i) => card(i, { tip: "soru", sure: s })), card(6, { tip: "demo" }), card(7, { tip: "rakam" })];
    const rows = patternTable(cards, { bicim: "reels" });
    expect(rows[0]).toMatchObject({ oge: "kanca_tip", deger: "soru", k: 6, n: 8, ort: 2.1, azOrnek: false, saglikNotu: false });
    expect(rows[0].shortcodes).toEqual(["s0", "s1", "s2", "s3", "s4", "s5"]);
    expect(`${rows[0].k}/${rows[0].n}`).toBe("6/8");
    expect(rows.find((r) => r.deger === "rakam")).toBeUndefined(); // k<2 yok
  });

  it("n<5 azOrnek; kısmi kartlar ve diğer biçim paydaya girmez", () => {
    const cards = [card(0, { tip: "soru" }), card(1, { tip: "soru" }), card(2, { tip: "soru" }), card(3, { durum: "kismi" }), card(4, { bicim: "carousel", tip: "soru" })];
    const rows = patternTable(cards, { bicim: "reels" });
    expect(rows[0]).toMatchObject({ k: 3, n: 3, azOrnek: true });
  });

  it("health: risk satırları en alta, notlu; sağlık dışında normal sıralı", () => {
    const cards = Array.from({ length: 6 }, (_, i) => card(i, { tip: i < 3 ? "soru" : "demo", sablon: i < 4 ? "liste" : "hikaye", risk: i < 5 ? ["once_sonra"] : [] }));
    const h = patternTable(cards, { bicim: "reels", health: true });
    expect(h.at(-1)).toMatchObject({ oge: "risk", deger: "once_sonra", k: 5, saglikNotu: true });
    expect(h.slice(0, -1).every((r) => !r.saglikNotu)).toBe(true);
    const plain = patternTable(cards, { bicim: "reels" });
    expect(plain.find((r) => r.oge === "risk")).toMatchObject({ saglikNotu: false });
    expect(plain[0]).toMatchObject({ oge: "risk", k: 5 }); // sağlık dışında risk normal satır: k=5 en üstte
  });

  it("boş girdi []; en çok 10 satır, k azalan; aynı kartta tekrar eden öğe bir kez", () => {
    expect(patternTable([], { bicim: "reels" })).toEqual([]);
    const tips = ["soru", "iddia", "rakam", "hikaye", "zit_gorus", "merak", "demo", "vaat", "diger"];
    const sablons = ["liste", "hikaye", "egitim_adim", "once_sonra", "pov", "mit_gercek"];
    const cards = Array.from({ length: 12 }, (_, i) => card(i, { tip: tips[i % 9], sablon: sablons[i % 6], cta: [{ tur: "kaydet", sn: 4 }, { tur: "kaydet", sn: 9 }] }));
    const rows = patternTable(cards, { bicim: "reels" });
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(rows.map((r) => r.k)).toEqual([...rows.map((r) => r.k)].sort((a, b) => b - a));
    const cta = rows.find((r) => r.oge === "cta_tur")!;
    expect(cta).toMatchObject({ k: 12, ort: 4 }); // kart başına bir kez, ilk sn
  });

  it("puan/tahmin alanı üretmez", () => {
    const rows = patternTable([card(0, { tip: "soru" }), card(1, { tip: "soru" })], { bicim: "reels" });
    expect(JSON.stringify(rows)).not.toMatch(/puan|skor|score|tahmin/i);
  });
});
