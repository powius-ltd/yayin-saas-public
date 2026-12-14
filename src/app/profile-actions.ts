"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { confirmField, startProfile, updateField, type FieldOutcome, type ProfileOutcome } from "@/lib/profile/service";
import { SKIP_COOKIE, SKIP_MAX_AGE_S } from "@/lib/profile/read";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Oturumdan kullanıcı + workspace (RLS: yalnız üyesi olduğu). Servis üyeliği ayrıca doğrular; yazma service rolüyle.
async function who(): Promise<{ userId: string; ws: string } | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data: ws } = await supabase.from("workspaces").select("id").limit(1).maybeSingle();
  return ws ? { userId: auth.user.id, ws: ws.id as string } : null;
}

const denied = { ok: false, error: "auth" } as const;

export async function startProfileAction(username: string): Promise<ProfileOutcome> {
  const w = await who();
  if (!w) return denied;
  const res = await startProfile(createAdminClient(), w, String(username));
  revalidatePath("/");
  return res;
}

export async function confirmFieldAction(field: string): Promise<FieldOutcome> {
  const w = await who();
  if (!w) return denied;
  const res = await confirmField(createAdminClient(), w, String(field));
  revalidatePath("/");
  return res;
}

export async function updateFieldAction(field: string, value: unknown): Promise<FieldOutcome> {
  const w = await who();
  if (!w) return denied;
  const res = await updateField(createAdminClient(), w, String(field), value);
  revalidatePath("/");
  return res;
}

// "Şimdilik geç": haritaya yönlendirme 30 gün kapanır (oturum şart; yalnız çerez).
export async function skipProfileAction(): Promise<{ ok: boolean }> {
  const w = await who();
  if (!w) return { ok: false };
  (await cookies()).set(SKIP_COOKIE, "1", { maxAge: SKIP_MAX_AGE_S, path: "/", sameSite: "lax", httpOnly: true });
  return { ok: true };
}
