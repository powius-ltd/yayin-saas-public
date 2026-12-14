import { createHash } from "node:crypto";
import { parseCsv } from "./csv";
import { currencyFromText, normHeader, normalizeEmail, parseAmount, parseDate } from "./parse-values";
import { detectTemplate, templateById, validMapping, type Field, type Mapping, type TemplateId } from "./templates";

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 10_000;

export type RowError = "invalid_date" | "invalid_email" | "invalid_amount" | "not_paid" | "short_row";
export type FileError = "too_large" | "too_many_rows" | "empty" | "bad_mapping";
export type SaleRow = {
  tarih: string; email_lower: string; tutar: number; para_birimi: string | null; urun: string | null;
  utm_source: string | null; utm_campaign: string | null; kaynak_sablon: TemplateId; satir_ozeti: string;
};
export type ErrorReport = Partial<Record<RowError, { count: number; lines: number[] }>>;
export type ParseResult =
  | { kind: "ok"; template: TemplateId; rows: SaleRow[]; errors: ErrorReport; errorCount: number; total: number }
  | { kind: "unmapped"; headers: string[]; sample: string[] }
  | { kind: "error"; code: FileError };

const clip = (v: string | undefined, n = 200) => {
  const s = (v ?? "").trim();
  return s ? s.slice(0, n) : null;
};

// Tekil satır özeti: sipariş no varsa o, yoksa alanlar + dosya içi tekrar sırası (aynı dosyada iki eş satır ayrı sayılır,
// aynı dosya ikinci kez yüklenince aynı özetleri üretir).
function rowHash(template: TemplateId, key: string): string {
  return createHash("sha256").update(`${template}\u0000${key}`).digest("hex");
}

export function parseSalesCsv(text: string, opts: { mapping?: Partial<Record<Field, number>> } = {}): ParseResult {
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) return { kind: "error", code: "too_large" };
  const lines = parseCsv(text);
  if (lines.length < 2) return { kind: "error", code: "empty" };
  if (lines.length - 1 > MAX_ROWS) return { kind: "error", code: "too_many_rows" };
  const headers = lines[0].cells.map((h) => h.trim());

  let template: TemplateId = "manual";
  let mapping: Mapping;
  let defaultCurrency: string | null = null;
  let dayFirst = true;
  let okStatus: string[] | undefined;
  if (opts.mapping) {
    if (!validMapping(opts.mapping, headers.length)) return { kind: "error", code: "bad_mapping" };
    mapping = opts.mapping;
  } else {
    const found = detectTemplate(headers);
    if (!found) return { kind: "unmapped", headers, sample: lines[1].cells.map((c) => c.trim().slice(0, 60)) };
    ({ mapping } = found);
    template = found.template.id;
    const t = templateById(template)!;
    ({ defaultCurrency, dayFirst, okStatus } = t);
  }

  const rows: SaleRow[] = [];
  const errors: ErrorReport = {};
  let errorCount = 0;
  const seen = new Map<string, number>();
  const fail = (code: RowError, line: number) => {
    const e = (errors[code] ??= { count: 0, lines: [] });
    e.count++;
    if (e.lines.length < 5) e.lines.push(line);
    errorCount++;
  };
  const need = Math.max(mapping.date, mapping.email, mapping.amount);

  for (const { line, cells } of lines.slice(1)) {
    if (cells.length <= need) {
      fail("short_row", line);
      continue;
    }
    const get = (f: Field) => (mapping[f] == null ? undefined : cells[mapping[f]!]);
    if (okStatus && get("status") != null && !okStatus.includes(normHeader(get("status")!))) {
      fail("not_paid", line);
      continue;
    }
    const tarih = parseDate(get("date")!, dayFirst);
    if (!tarih) {
      fail("invalid_date", line);
      continue;
    }
    const email = normalizeEmail(get("email")!);
    if (!email) {
      fail("invalid_email", line);
      continue;
    }
    const rawAmount = get("amount")!;
    const tutar = parseAmount(rawAmount);
    if (tutar == null || tutar <= 0) {
      fail("invalid_amount", line);
      continue;
    }
    const cur = get("currency");
    const para_birimi = (cur && currencyFromText(cur)) || currencyFromText(rawAmount) || defaultCurrency;
    const urun = clip(get("product"));
    const rowId = clip(get("rowId"));
    let key = rowId ? `id:${rowId}` : [tarih, email, tutar.toFixed(2), para_birimi ?? "", urun ?? ""].join("|");
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (!rowId) key += `#${n}`;
    else if (n > 1) continue; // aynı sipariş no dosyada iki kez: bir satış
    rows.push({
      tarih, email_lower: email, tutar, para_birimi, urun, utm_source: clip(get("utmSource")), utm_campaign: clip(get("utmCampaign")),
      kaynak_sablon: template, satir_ozeti: rowHash(template, key),
    });
  }
  return { kind: "ok", template, rows, errors, errorCount, total: lines.length - 1 };
}
