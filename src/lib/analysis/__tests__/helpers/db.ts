import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Yerel Supabase test yardımcısı (anahtarlar `supabase status -o env`'den; .env okunmaz). Yığın kapalıysa env null → testler atlanır.
export function localEnv(): Record<string, string> | null {
  try {
    const out = execSync("supabase status -o env", { stdio: ["ignore", "pipe", "ignore"], timeout: 20000 }).toString();
    const env: Record<string, string> = {};
    for (const line of out.split("\n")) {
      const m = line.match(/^(\w+)="?(.*?)"?$/);
      if (m) env[m[1]] = m[2];
    }
    return env.API_URL && env.SERVICE_ROLE_KEY && env.ANON_KEY ? env : null;
  } catch {
    return null;
  }
}

export type TestWs = { userId: string; ws: string; client: SupabaseClient };

export async function makeWorkspace(admin: SupabaseClient, env: Record<string, string>, email: string): Promise<TestWs> {
  const { data, error } = await admin.auth.admin.createUser({ email, password: "pass-12345!", email_confirm: true });
  if (error) throw error;
  const client = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false } });
  const { error: e2 } = await client.auth.signInWithPassword({ email, password: "pass-12345!" });
  if (e2) throw e2;
  const { data: m } = await admin.from("members").select("workspace_id").eq("user_id", data.user.id).single();
  return { userId: data.user.id, ws: m!.workspace_id as string, client };
}

export const reelUrl = (sc: string) => `https://www.instagram.com/reel/${sc}/`;

export async function addCompetitorPost(admin: SupabaseClient, ws: string, sc: string, mediaType = "VIDEO", extra: Record<string, unknown> = {}): Promise<string> {
  // Workspace başına en çok 5 rakip: ilk rakibi yeniden kullan.
  let comp = (await admin.from("competitors").select("id").eq("workspace_id", ws).limit(1).maybeSingle()).data as { id: string } | null;
  if (!comp) {
    const c = await admin.from("competitors").insert({ workspace_id: ws, username: `t_${sc}`.toLowerCase().slice(0, 30) }).select("id").single();
    if (c.error) throw new Error(c.error.message);
    comp = c.data as { id: string };
  }
  const p = await admin.from("competitor_posts").insert({ competitor_id: comp.id, workspace_id: ws, external_id: sc, permalink: reelUrl(sc), media_type: mediaType, caption: "Test açıklaması", ...extra }).select("id").single();
  if (p.error) throw new Error(p.error.message);
  return p.data.id as string;
}

export async function addOwnItem(admin: SupabaseClient, ws: string, sc: string, mediaType = "REELS", extra: Record<string, unknown> = {}): Promise<string> {
  let conn = (await admin.from("connections").select("id").eq("workspace_id", ws).maybeSingle()).data as { id: string } | null;
  if (!conn) {
    const c = await admin.from("connections").insert({ workspace_id: ws, provider: "zernio" }).select("id").single();
    if (c.error) throw new Error(c.error.message);
    conn = c.data as { id: string };
  }
  const i = await admin.from("content_items").insert({ connection_id: conn.id, workspace_id: ws, external_id: sc, permalink: reelUrl(sc), media_type: mediaType, caption: "Kendi gönderim", ...extra }).select("id").single();
  if (i.error) throw new Error(i.error.message);
  return i.data.id as string;
}

export async function cleanup(admin: SupabaseClient, list: TestWs[], shortcodes: string[]): Promise<void> {
  if (shortcodes.length) await admin.from("post_analysis").delete().in("shortcode", shortcodes);
  for (const w of list) if (w.ws) await admin.from("workspaces").delete().eq("id", w.ws);
  for (const w of list) await admin.auth.admin.deleteUser(w.userId);
}
