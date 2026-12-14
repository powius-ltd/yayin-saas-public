"use server";

import { revalidatePath } from "next/cache";
import { acceptCandidatesFor, canSuggestMore, rejectCandidateFor, runDiscovery } from "@/lib/competitors/discovery";
import { rateLimit } from "@/lib/billing/usage";
import { recomputeQuality } from "@/lib/profile/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type CandidateError = "auth" | "invalid" | "limit" | "budget" | "no_profile" | "failed" | "daily";
export type CandidateResult = { ok: true; added?: number } | { ok: false; error: CandidateError };

// Oturumdaki kullanıcının workspace'i (RLS: yalnız üyesi olduğu). Yazma işleri service rolüyle, bu ws ile sınırlı.
async function session(): Promise<{ ws: string } | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data: ws } = await supabase.from("workspaces").select("id").limit(1).maybeSingle();
  return ws ? { ws: ws.id as string } : null;
}

export async function acceptCandidates(usernames: string[]): Promise<CandidateResult> {
  const s = await session();
  if (!s) return { ok: false, error: "auth" };
  if (!Array.isArray(usernames)) return { ok: false, error: "invalid" };
  const admin = createAdminClient();
  const res = await acceptCandidatesFor(admin, s.ws, usernames.map(String));
  if (res.ok) await recomputeQuality(admin, s.ws);
  revalidatePath("/");
  return res.ok ? { ok: true, added: res.added } : { ok: false, error: res.error };
}

export async function rejectCandidate(username: string): Promise<CandidateResult> {
  const s = await session();
  if (!s) return { ok: false, error: "auth" };
  const done = await rejectCandidateFor(createAdminClient(), s.ws, String(username));
  revalidatePath("/");
  return done ? { ok: true } : { ok: false, error: "invalid" };
}

// Sonraki 8 öneri; ≥%80 kullanımda kapalı.
export async function refreshCandidates(): Promise<CandidateResult> {
  const s = await session();
  if (!s) return { ok: false, error: "auth" };
  const admin = createAdminClient();
  if (!(await canSuggestMore(admin, s.ws))) return { ok: false, error: "budget" };
  // Hız sınırı: ücretli keşfi tekrar tekrar tetiklemeyi keser (bütçe kapısının yanında).
  if (!(await rateLimit(admin, s.ws, "discovery_refresh"))) return { ok: false, error: "daily" };
  const res = await runDiscovery(admin, s.ws, { refresh: true });
  revalidatePath("/");
  return res.ok ? { ok: true } : { ok: false, error: res.code };
}
