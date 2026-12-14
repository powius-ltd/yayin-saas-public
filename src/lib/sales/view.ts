// Satış kutusu görünümü (saf): sales_daily satırlarından bu ay adet + para birimi başına tutar, son 30 gün günlük adet.
// Gün ve ay Europe/Istanbul'a göre.

export type DailySale = { gun: string; para_birimi: string | null; adet: number | string; toplam: number | string };
export type CurrencyTotal = { currency: string | null; count: number; total: number };
export type SalesView = {
  total: number; // tüm zamanlar satış satırı (0 → boş kutu)
  monthCount: number;
  monthTotals: CurrencyTotal[]; // adet çoktan aza; TRY ve USD toplanmaz
  spark: number[]; // son 30 gün, eskiden yeniye
  last30: number;
  unknownSource: number; // kişi eşlemesi yok (attribution.ts): şimdilik tüm satışlar
};

const TZ = "Europe/Istanbul";
export const SPARK_DAYS = 30;

export function istanbulDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function shiftDay(day: string, delta: number): string {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + delta);
  return t.toISOString().slice(0, 10);
}

// Sorgu başlangıcı: ay başı ile 29 gün öncesinin erkeni, İstanbul gece yarısı (UTC+3, yaz saati yok).
export function salesWindowStart(now: Date = new Date()): string {
  const today = istanbulDay(now);
  const first = [`${today.slice(0, 8)}01`, shiftDay(today, -(SPARK_DAYS - 1))].sort()[0];
  return new Date(`${first}T00:00:00+03:00`).toISOString();
}

export function buildSalesView(total: number, daily: DailySale[], now: Date = new Date()): SalesView {
  const today = istanbulDay(now);
  const month = today.slice(0, 7);
  const days = Array.from({ length: SPARK_DAYS }, (_, i) => shiftDay(today, i - (SPARK_DAYS - 1)));
  const byDay = new Map(days.map((d) => [d, 0]));
  const totals = new Map<string | null, CurrencyTotal>();
  let monthCount = 0;
  for (const r of daily) {
    const n = Number(r.adet);
    if (byDay.has(r.gun)) byDay.set(r.gun, byDay.get(r.gun)! + n);
    if (r.gun.slice(0, 7) !== month) continue;
    monthCount += n;
    const t = totals.get(r.para_birimi) ?? { currency: r.para_birimi, count: 0, total: 0 };
    t.count += n;
    t.total = Math.round((t.total + Number(r.toplam)) * 100) / 100;
    totals.set(r.para_birimi, t);
  }
  const spark = days.map((d) => byDay.get(d)!);
  return {
    total, monthCount, spark, last30: spark.reduce((a, b) => a + b, 0), unknownSource: total,
    monthTotals: [...totals.values()].sort((a, b) => b.count - a.count || b.total - a.total),
  };
}
