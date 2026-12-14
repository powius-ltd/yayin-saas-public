"use server";

import { revalidatePath } from "next/cache";
import { MAX_COMPETITORS } from "@/lib/competitors/schedule";
import { runCompetitorFetch, type DueCompetitor } from "@/lib/competitors/service";
import type { FetchErrorCode } from "@/lib/competitors/types";
import { parseUsername } from "@/lib/competitors/username";
import { recomputeQuality } from "@/lib/profile/service";
import { rateLimit } from "@/lib/billing/usage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ActionError = FetchErrorCode | "invalid" | "limit" | "exists" | "auth" | "daily";
export type ActionResult = { ok: true } | { ok: false; error: ActionError };

const FREQUENCIES = ["daily", "weekly", "monthly"] as const;
// Bu hatalarda satır listede kalmasın (hesap çekilemez): yalnız ekleme sırasında silinir.
const DROP_ON_ADD: FetchErrorCode[] = ["not_business", "not_public", "budget"];

export async function addCompetitor(username: string, frequency: string): Promise<ActionResult> {
  const parsed = parseUsername(username);
  if (!parsed.ok || !(FREQUENCIES as readonly string[]).includes(frequency)) return { ok: false, error: "invalid" };
  const name = parsed.username;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "auth" };

  // RLS: yalnız üyesi olduğu workspace döner.
  const { data: ws } = await supabase.from("workspaces").select("id").limit(1).maybeSingle();
  if (!ws) return { ok: false, error: "auth" };

  // Tekrar ve sınır ön kontrolü (kesin kural DB'de: unique kısıt + tetikleyici; yarışta onlar yakalar).
  const { data: existing } = await supabase.from("competitors").select("username");
  if (existing?.some((r) => r.username === name)) return { ok: false, error: "exists" };
  if ((existing?.length ?? 0) >= MAX_COMPETITORS) return { ok: false, error: "limit" };

  // Günlük ekleme sınırı (ekle-sil döngüsüyle bütçe tüketmeyi keser), insert'ten önce.
  const admin = createAdminClient();
  if (!(await rateLimit(admin, ws.id, "competitor_add"))) return { ok: false, error: "daily" };

  // Service rolüyle insert (istemcinin insert yetkisi yok, 0015): ws yukarıda RLS ile üyelikten çözüldü, sıklık doğrulandı;
  // 5 rakip sınır tetikleyicisi service rolünde de geçerli.
  const { data: row, error } = await admin
    .from("competitors")
    .insert({ workspace_id: ws.id, username: name, frequency })
    .select("id, workspace_id, username, frequency, attempts")
    .single();
  if (error || !row) {
    if (error?.code === "23505") return { ok: false, error: "exists" };
    if (error?.code === "23514") return { ok: false, error: "limit" };
    return { ok: false, error: "failed" };
  }

  const outcome = await runCompetitorFetch(admin, row as DueCompetitor, { guard: true });
  if (!outcome.ok && DROP_ON_ADD.includes(outcome.code)) await admin.from("competitors").delete().eq("id", row.id);
  await recomputeQuality(admin, ws.id); // öneri kalitesi: onaylı rakip sayısı
  revalidatePath("/");
  return outcome.ok ? { ok: true } : { ok: false, error: outcome.code };
}

export async function fetchCompetitorNow(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  // RLS: başka workspace'in rakibi görünmez, satır gelmez.
  const { data: row } = await supabase
    .from("competitors")
    .select("id, workspace_id, username, frequency, attempts")
    .eq("id", String(id))
    .maybeSingle();
  if (!row) return { ok: false, error: "auth" };

  // Hız sınırı: rakip başına saatte 2, workspace başına günde 20 (ücretli yeniden çekimi sınırlar).
  const admin = createAdminClient();
  const ws = (row as { workspace_id: string }).workspace_id;
  if (!(await rateLimit(admin, ws, "refetch_one", row.id)) || !(await rateLimit(admin, ws, "refetch_ws"))) return { ok: false, error: "daily" };
  const outcome = await runCompetitorFetch(admin, row as DueCompetitor, { guard: true });
  revalidatePath("/");
  return outcome.ok ? { ok: true } : { ok: false, error: outcome.code };
}

export async function removeCompetitor(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("competitors").delete().eq("id", String(id));
  if (!error) {
    const { data: ws } = await supabase.from("workspaces").select("id").limit(1).maybeSingle();
    if (ws) await recomputeQuality(createAdminClient(), ws.id);
  }
  revalidatePath("/");
  return error ? { ok: false, error: "auth" } : { ok: true };
}
