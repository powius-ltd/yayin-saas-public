"use server";

import { revalidatePath } from "next/cache";
import { MAX_BYTES, parseSalesCsv, type ErrorReport, type FileError } from "@/lib/sales/import";
import { insertSales } from "@/lib/sales/store";
import { OPTIONAL, REQUIRED, type Field, type TemplateId } from "@/lib/sales/templates";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type SalesImportReport = { template: TemplateId; total: number; inserted: number; duplicates: number; errorCount: number; errors: ErrorReport };
export type SalesImportResult =
  | { ok: true; report: SalesImportReport }
  | { ok: false; error: "unmapped"; headers: string[]; sample: string[] }
  | { ok: false; error: FileError | "auth" | "no_file" | "failed" };

const FIELDS = new Set<string>([...REQUIRED, ...OPTIONAL]);

// İstemciden gelen eşleme JSON'u: yalnız bilinen alanlar, tamsayı indeks. Geçerlilik parseSalesCsv'de (validMapping).
function readMapping(raw: FormDataEntryValue | null): Partial<Record<Field, number>> | undefined | null {
  if (raw == null || raw === "") return undefined;
  try {
    const obj = JSON.parse(String(raw)) as Record<string, unknown>;
    const out: Partial<Record<Field, number>> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (!FIELDS.has(k)) return null;
      if (v === null || v === "") continue;
      out[k as Field] = Number(v);
    }
    return out;
  } catch {
    return null;
  }
}

export async function importSales(form: FormData): Promise<SalesImportResult> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "auth" };
  // RLS: yalnız üyesi olunan workspace döner.
  const { data: ws } = await supabase.from("workspaces").select("id").limit(1).maybeSingle();
  if (!ws) return { ok: false, error: "auth" };

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "no_file" };
  if (file.size > MAX_BYTES) return { ok: false, error: "too_large" };
  const mapping = readMapping(form.get("mapping"));
  if (mapping === null) return { ok: false, error: "bad_mapping" };

  const parsed = parseSalesCsv(await file.text(), { mapping });
  if (parsed.kind === "error") return { ok: false, error: parsed.code };
  if (parsed.kind === "unmapped") return { ok: false, error: "unmapped", headers: parsed.headers, sample: parsed.sample };
  try {
    const inserted = await insertSales(createAdminClient(), ws.id, parsed.rows);
    revalidatePath("/");
    return {
      ok: true,
      report: { template: parsed.template, total: parsed.total, inserted, duplicates: parsed.rows.length - inserted, errorCount: parsed.errorCount, errors: parsed.errors },
    };
  } catch {
    return { ok: false, error: "failed" };
  }
}
