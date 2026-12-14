import { describe, expect, it } from "vitest";
import { foldTr, hasCta, isTurkish, jaccard, stemKeywords } from "..";

describe("text", () => {
  it("foldTr: İ / ı katlama", () => {
    expect(foldTr("İstanbul")).toBe("istanbul");
    expect(foldTr("ISPARTA")).toBe("isparta");
    expect(foldTr("Çıkış Şöyle Ğüzel")).toBe("cikis soyle guzel");
  });
  it("jaccard", () => {
    expect(jaccard(["a", "b"], ["b", "c"])).toBeCloseTo(1 / 3);
    expect(jaccard([], [])).toBe(0);
  });
  it("stemKeywords: ≥5 harfte kök önek", () => {
    expect(stemKeywords(["Seramikler", "seramik atölyesi"])).toEqual(["seram", "atoly"]);
    expect(stemKeywords(["Kurs"])).toEqual(["kurs"]);
  });
  it("isTurkish: Türkçe / İngilizce / belirsiz", () => {
    expect(isTurkish("Seramik atölyesi ve online kurslar için buradayız, bizi takip edin ve ürünlerimize göz atın")).toBe(true);
    expect(isTurkish("Handmade ceramics for your home. Follow us for new drops and studio updates every week")).toBe(false);
    expect(isTurkish("kısa")).toBeNull();
  });
});

describe("hasCta", () => {
  it("Türkçe satış çağrıları", () => {
    for (const c of [
      "Detaylar için DM at", "Yoruma PLAN yaz, sana göndereyim", "Başvuru linkte", "Kayıtlar açıldı", "Hemen başvur", "Ücretsiz ders",
      "Fiyat için yaz", "12 haftalık program", "Bilgi biyografide", "dm'den ulaş", "İLK DERS HEDİYE",
    ]) expect(hasCta(c), c).toBe(true);
  });
  it("çağrı olmayan açıklamalar, boş girdi", () => {
    for (const c of ["Bugün hava çok güzel", "Kahvaltı sofrası #lezzet", ""]) expect(hasCta(c), c).toBe(false);
    expect(hasCta(null)).toBe(false);
    expect(hasCta(undefined)).toBe(false);
  });
});
