"use server";

import { revalidatePath } from "next/cache";
import { enqueueManual, type EnqueueError } from "@/lib/analysis/enqueue";
import type { AnalysisSource } from "@/lib/analysis/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type AnalysisActionResult = { ok: true; jobId: string; existing: boolean } | { ok: false; error: EnqueueError };

// "Videoyu incele": workspace İSTEMCİDEN alınmaz. Gönderi kullanıcı oturumuyla (RLS) okunur, workspace_id oradan gelir,
// üyelik ayrıca sunucuda is_member ile doğrulanır; sonra service rolüyle sıraya konur (hız sınırı enqueueManual içinde).
export async function requestAnalysis(source: string, postId: string): Promise<AnalysisActionResult> {
  if (source !== "competitor" && source !== "own") return { ok: false, error: "unsupported" };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "auth" };
  const table = source === "competitor" ? "competitor_posts" : "content_items";
  const { data: post } = await supabase.from(table).select("workspace_id").eq("id", String(postId)).maybeSingle();
  if (!post) return { ok: false, error: "auth" }; // yok ya da başka workspace'in (RLS)
  const workspaceId = (post as { workspace_id: string }).workspace_id;
  const { data: member } = await supabase.rpc("is_member", { ws: workspaceId });
  if (member !== true) return { ok: false, error: "auth" };

  const res = await enqueueManual(createAdminClient(), { source: source as AnalysisSource, postId: String(postId), workspaceId });
  if (res.ok) revalidatePath("/");
  return res;
}
