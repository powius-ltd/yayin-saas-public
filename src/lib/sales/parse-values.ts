// Hücre değerlerini çözen saf işlevler: tutar, para birimi, tarih, e-posta, başlık adı.

export function normHeader(h: string): string {
  return h.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const SYMBOLS: [RegExp, string][] = [[/\$|usd/i, "USD"], [/₺|\btl\b|try/i, "TRY"], [/€|eur/i, "EUR"], [/£|gbp/i, "GBP"]];

export function currencyFromText(v: string): string | null {
  const s = v.trim();
  if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();
  for (const [re, code] of SYMBOLS) if (re.test(s)) return code;
  return null;
}

// "1.250,50" | "1,250.50" | "1250.50" | "1250,5" | "₺49" | "$49.00" | "49 TL" → sayı; okunamazsa null.
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(s) || /-/.test(s.slice(1))) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? "." : ",";
    s = s.replace(dec === "." ? /,/g : /\./g, "").replace(",", ".");
  } else if (lastComma >= 0) {
    // Tek ayraç virgül: birden çok virgül ya da sonrası tam 3 hane → binlik; değilse ondalık.
    const parts = s.split(",");
    s = parts.length > 2 || parts[1].length === 3 ? parts.join("") : `${parts[0]}.${parts[1]}`;
  } else if (lastDot >= 0) {
    // Ödeme dışa aktarımlarında kuruş 2 hanedir: tek noktadan sonra tam 3 hane binlik sayılır ("1.250" = 1250).
    const parts = s.split(".");
    if (parts.length > 2 || parts[1].length === 3) s = parts.join("");
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function normalizeEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return EMAIL.test(e) && e.length <= 320 ? e : null;
}

function iso(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): string | null {
  const t = Date.UTC(y, mo - 1, d, h, mi, s);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) return null;
  return dt.toISOString();
}

// ISO (saat dilimli ya da değil), "03.11.2026 14:22", "03/11/2026" (tek anlamlı değilse dayFirst). Saat dilimi yoksa UTC.
export function parseDate(raw: string, dayFirst: boolean): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
  if (m) {
    if (m[7]) {
      const d = new Date(s.replace(" ", "T"));
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    return iso(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  }
  m = s.match(/^(\d{1,2})([./-])(\d{1,2})\2(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i);
  if (!m) return null;
  let [a, b] = [+m[1], +m[3]];
  const df = m[2] === "." ? true : a > 12 ? true : b > 12 ? false : dayFirst;
  if (!df) [a, b] = [b, a];
  let h = +(m[5] ?? 0);
  if (m[8]) h = (h % 12) + (m[8].toLowerCase() === "pm" ? 12 : 0);
  return iso(+m[4], b, a, h, +(m[6] ?? 0), +(m[7] ?? 0));
}
