import { describe, expect, it } from "vitest";
import { parseSalesCsv, MAX_ROWS, type ParseResult } from "../import";
import { parseAmount, parseDate } from "../parse-values";

// Tüm adresler uydurma (@example.com).
const STRIPE = [
  '"id","Description","Created date (UTC)","Amount","Amount Refunded","Currency","Status","Customer ID","Customer Email","utm_source (metadata)"',
  '"ch_1","Coaching 1:1","2026-11-03 14:22:10","149.00","0.00","usd","Paid","cus_1","Ayse@Example.com","instagram"',
  '"ch_2","Course","2026-11-04 09:00:00","49.00","0.00","usd","Failed","cus_2","b@example.com",""',
  '"ch_3","Course, bundle","2026-11-05 10:00:00","1,249.50","0.00","try","Paid","cus_3"," C@example.com ",""',
].join("\r\n");

const SHOPIER = "﻿Sipariş No;Sipariş Tarihi;Ürün Adı;Alıcı E-postası;Toplam Tutar\n1001;03.11.2026 14:22;Eğitim;d@example.com;1.250,50\n1002;04.11.2026;Eğitim;e@example.com;750\n";

const SKOOL = "FirstName,LastName,Email,JoinedDate,Price,Tier\nAda,X,f@example.com,2026-11-02,$29,Premium\nBo,Y,g@example.com,2026-11-02,0,Free\n";

function ok(r: ParseResult) {
  if (r.kind !== "ok") throw new Error(`beklenen ok, gelen ${r.kind}`);
  return r;
}

describe("parseSalesCsv şablonları", () => {
  it("Stripe: tanır, başarısızı not_paid sayar, e-posta küçük harf, para birimi büyük harf", () => {
    const r = ok(parseSalesCsv(STRIPE));
    expect(r.template).toBe("stripe");
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ email_lower: "ayse@example.com", tutar: 149, para_birimi: "USD", urun: "Coaching 1:1", utm_source: "instagram", tarih: "2026-11-03T14:22:10.000Z" });
    expect(r.rows[1]).toMatchObject({ email_lower: "c@example.com", tutar: 1249.5, para_birimi: "TRY", urun: "Course, bundle" });
    expect(r.errors.not_paid).toEqual({ count: 1, lines: [3] });
  });

  it("Shopier: BOM + ; ayraç + gün önce tarih, varsayılan TRY", () => {
    const r = ok(parseSalesCsv(SHOPIER));
    expect(r.template).toBe("shopier");
    expect(r.rows.map((x) => [x.tutar, x.para_birimi, x.tarih.slice(0, 10)])).toEqual([[1250.5, "TRY", "2026-11-03"], [750, "TRY", "2026-11-04"]]);
  });

  it("Skool: fiyat simgesinden USD, 0 fiyat hatalı satır", () => {
    const r = ok(parseSalesCsv(SKOOL));
    expect(r.template).toBe("skool");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ tutar: 29, para_birimi: "USD", urun: "Premium" });
    expect(r.errors.invalid_amount?.count).toBe(1);
  });
});

describe("tanınmayan başlık + eşleme", () => {
  const CSV = "when,buyer,paid,cur,thing\n2026-11-10,h@example.com,10.5,EUR,Ebook\n";
  it("başlık tanınmazsa sütunları ve örnek satırı döner", () => {
    const r = parseSalesCsv(CSV);
    expect(r).toEqual({ kind: "unmapped", headers: ["when", "buyer", "paid", "cur", "thing"], sample: ["2026-11-10", "h@example.com", "10.5", "EUR", "Ebook"] });
  });
  it("koçun eşlemesiyle okunur (manual)", () => {
    const r = ok(parseSalesCsv(CSV, { mapping: { date: 0, email: 1, amount: 2, currency: 3, product: 4 } }));
    expect(r.template).toBe("manual");
    expect(r.rows[0]).toMatchObject({ tutar: 10.5, para_birimi: "EUR", urun: "Ebook", kaynak_sablon: "manual" });
  });
  it("eksik ya da tekrarlı eşleme reddedilir", () => {
    expect(parseSalesCsv(CSV, { mapping: { date: 0, email: 1 } as never })).toEqual({ kind: "error", code: "bad_mapping" });
    expect(parseSalesCsv(CSV, { mapping: { date: 0, email: 0, amount: 2 } })).toEqual({ kind: "error", code: "bad_mapping" });
    expect(parseSalesCsv(CSV, { mapping: { date: 0, email: 1, amount: 9 } })).toEqual({ kind: "error", code: "bad_mapping" });
  });
});

describe("hatalı satırlar yüklemeyi düşürmez", () => {
  it("her kod sayılır, satır no raporlanır, geçerli satırlar kalır", () => {
    const csv = [
      "date,email,amount",
      "2026-11-01,a@example.com,10",
      "not-a-date,b@example.com,10",
      "2026-11-01,not-an-email,10",
      "2026-11-01,c@example.com,abc",
      "2026-11-01,d@example.com,-5",
      "2026-11-01",
      "",
      "2026-11-02,e@example.com,20",
    ].join("\n");
    const r = ok(parseSalesCsv(csv, { mapping: { date: 0, email: 1, amount: 2 } }));
    expect(r.rows).toHaveLength(2);
    expect(r.errorCount).toBe(5);
    expect(r.errors).toEqual({
      invalid_date: { count: 1, lines: [3] }, invalid_email: { count: 1, lines: [4] }, invalid_amount: { count: 2, lines: [5, 6] }, short_row: { count: 1, lines: [7] },
    });
    expect(r.total).toBe(7);
  });
  it("dosya sınırları: boş, > 10.000 satır, > 2 MB", () => {
    expect(parseSalesCsv("date,email,amount\n")).toEqual({ kind: "error", code: "empty" });
    const many = ["date,email,amount", ...Array.from({ length: MAX_ROWS + 1 }, (_, i) => `2026-11-01,u${i}@example.com,1`)].join("\n");
    expect(parseSalesCsv(many)).toEqual({ kind: "error", code: "too_many_rows" });
    expect(parseSalesCsv("x".repeat(2 * 1024 * 1024 + 1))).toEqual({ kind: "error", code: "too_large" });
  });
});

describe("çift yükleme", () => {
  it("aynı dosya iki kez aynı özetleri üretir; dosya içi eş satırlar ayrı sayılır", () => {
    const csv = "date,email,amount\n2026-11-01,a@example.com,10\n2026-11-01,a@example.com,10\n";
    const m = { mapping: { date: 0, email: 1, amount: 2 } };
    const one = ok(parseSalesCsv(csv, m)).rows.map((r) => r.satir_ozeti);
    const two = ok(parseSalesCsv(csv, m)).rows.map((r) => r.satir_ozeti);
    expect(one).toEqual(two);
    expect(new Set(one).size).toBe(2);
  });
  it("sipariş no aynıysa satır alanları farklı olsa da aynı özet (Stripe id)", () => {
    const a = ok(parseSalesCsv(STRIPE)).rows[0].satir_ozeti;
    const b = ok(parseSalesCsv(STRIPE.replace("Coaching 1:1", "Coaching (renamed)"))).rows[0].satir_ozeti;
    expect(a).toBe(b);
  });
});

describe("değer çözücüler", () => {
  it("tutar biçimleri", () => {
    expect(["1.250,50", "1,250.50", "1250.50", "1250,5", "₺49", "$49.00", "49 TL", "1.250", "abc", "-5"].map(parseAmount)).toEqual([
      1250.5, 1250.5, 1250.5, 1250.5, 49, 49, 49, 1250, null, -5,
    ]);
  });
  it("tarih biçimleri", () => {
    expect(parseDate("2026-11-03T14:22:10+03:00", false)).toBe("2026-11-03T11:22:10.000Z");
    expect(parseDate("03/11/2026", false)).toBe("2026-03-11T00:00:00.000Z");
    expect(parseDate("03/11/2026", true)).toBe("2026-11-03T00:00:00.000Z");
    expect(parseDate("25/11/2026", false)).toBe("2026-11-25T00:00:00.000Z");
    expect(parseDate("31.02.2026", true)).toBeNull();
  });
});
