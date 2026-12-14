import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Yerel Supabase gerekir (anahtarlar `supabase status -o env`'den; .env okunmaz). Yığın kapalıysa atlanır.
function localEnv(): Record<string, string> | null {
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

const env = localEnv();
const run = env ? describe : describe.skip;

run("İşletme profili RLS", () => {
  const stamp = Date.now();
  let admin: SupabaseClient, a: SupabaseClient, b: SupabaseClient;
  const users: string[] = [];
  let wsA = "", wsB = "";

  async function signIn(email: string) {
    const { data, error } = await admin.auth.admin.createUser({ email, password: "pass-12345!", email_confirm: true });
    if (error) throw error;
    users.push(data.user.id);
    const c = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    const { error: e2 } = await c.auth.signInWithPassword({ email, password: "pass-12345!" });
    if (e2) throw e2;
    const { data: ws } = await admin.from("members").select("workspace_id").eq("user_id", data.user.id).single();
    return { c, ws: ws!.workspace_id as string };
  }

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    ({ c: a, ws: wsA } = await signIn(`prof-a-${stamp}@example.test`));
    ({ c: b, ws: wsB } = await signIn(`prof-b-${stamp}@example.test`));
    for (const [ws, u] of [[wsA, "demo_a"], [wsB, "demo_b"]]) {
      const { error } = await admin.from("business_profiles").insert({ workspace_id: ws, ig_username: u, draft_status: "ready" });
      if (error) throw error;
    }
  });

  afterAll(async () => {
    for (const ws of [wsA, wsB]) if (ws) await admin.from("workspaces").delete().eq("id", ws);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it("üye yalnız kendi profilini görür; B, A'yı göremez", async () => {
    const { data } = await a.from("business_profiles").select("workspace_id, ig_username");
    expect(data).toHaveLength(1);
    expect(data![0].workspace_id).toBe(wsA);
    const cross = await b.from("business_profiles").select("workspace_id").eq("workspace_id", wsA);
    expect(cross.data).toHaveLength(0);
  });

  it("istemci insert/update/delete yapamaz (izin hatası)", async () => {
    const ins = await a.from("business_profiles").insert({ workspace_id: wsA });
    expect(ins.error?.code).toBe("42501");
    const upd = await a.from("business_profiles").update({ quality: 100 }).eq("workspace_id", wsA);
    expect(upd.error?.code).toBe("42501");
    const del = await a.from("business_profiles").delete().eq("workspace_id", wsA);
    expect(del.error?.code).toBe("42501");
    const { data } = await admin.from("business_profiles").select("quality").eq("workspace_id", wsA).single();
    expect(data!.quality).toBe(0);
  });

  it("service rolü yazar; kısıtlar uygulanır", async () => {
    const ok = await admin
      .from("business_profiles")
      .update({ quality: 50, product_type: "course", keywords: ["seramik"], field_state: { product: { src: "ai" } }, version: 2 })
      .eq("workspace_id", wsA);
    expect(ok.error).toBeNull();
    const badType = await admin.from("business_profiles").update({ product_type: "x" }).eq("workspace_id", wsA);
    expect(badType.error?.code).toBe("23514");
    const tooMany = await admin.from("business_profiles").update({ keywords: Array.from({ length: 11 }, (_, i) => `k${i}`) }).eq("workspace_id", wsA);
    expect(tooMany.error?.code).toBe("23514");
    const longText = await admin.from("business_profiles").update({ product_text: "x".repeat(201) }).eq("workspace_id", wsA);
    expect(longText.error?.code).toBe("23514");
  });

  it("anon istemci okuyamaz: boş ya da 42501", async () => {
    const anon = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    const { data, error } = await anon.from("business_profiles").select("workspace_id");
    if (error) expect(error.code).toBe("42501");
    else expect(data).toHaveLength(0);
  });

  it("runs.kind profile_draft / competitor_discovery kabul; birleşik liste eskileri korur", async () => {
    for (const kind of ["profile_draft", "competitor_discovery", "competitor_fetch", "own_content_fetch"]) {
      const r = await admin.from("runs").insert({ workspace_id: wsA, kind, status: "ok" });
      expect(r.error).toBeNull();
    }
    const bad = await admin.from("runs").insert({ workspace_id: wsA, kind: "nope", status: "ok" });
    expect(bad.error?.code).toBe("23514");
  });
});
