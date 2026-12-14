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

run("İçerik kutusu RLS", () => {
  const stamp = Date.now();
  let admin: SupabaseClient, a: SupabaseClient, b: SupabaseClient;
  const users: string[] = [];
  let wsA = "", wsB = "", connA = "", connB = "";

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
    ({ c: a, ws: wsA } = await signIn(`rls-a-${stamp}@example.test`));
    ({ c: b, ws: wsB } = await signIn(`rls-b-${stamp}@example.test`));
    const mk = async (ws: string, username: string) => {
      const { data, error } = await admin
        .from("connections")
        .insert({ workspace_id: ws, provider: "zernio", username })
        .select("id")
        .single();
      if (error) throw error;
      await admin.from("content_items").insert({ connection_id: data.id, workspace_id: ws, external_id: "p1", media_type: "REELS", views: 10 });
      await admin.from("metrics_daily").insert({ connection_id: data.id, workspace_id: ws, date: "2026-11-01", reach: 5 });
      return data.id as string;
    };
    connA = await mk(wsA, "demo_a");
    connB = await mk(wsB, "demo_b");
  });

  afterAll(async () => {
    // Workspace silinince bağlantılar, içerik ve günlükler zincirleme gider.
    for (const ws of [wsA, wsB]) if (ws) await admin.from("workspaces").delete().eq("id", ws);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it("üye kendi satırlarını görür", async () => {
    for (const t of ["connections", "content_items", "metrics_daily"]) {
      const { data } = await a.from(t).select("workspace_id");
      expect(data).toHaveLength(1);
      expect(data![0].workspace_id).toBe(wsA);
    }
  });

  it("A, B'nin satırını göremez", async () => {
    for (const t of ["connections", "content_items", "metrics_daily"]) {
      const { data } = await a.from(t).select("id").eq("workspace_id", wsB);
      expect(data).toHaveLength(0);
    }
    const { data } = await b.from("connections").select("id").eq("id", connA);
    expect(data).toHaveLength(0);
  });

  it("istemci insert/update/delete yapamaz", async () => {
    for (const t of ["connections", "content_items", "metrics_daily"]) {
      const row: Record<string, string> =
        t === "connections"
          ? { workspace_id: wsA, provider: "zernio" }
          : t === "content_items"
            ? { connection_id: connA, workspace_id: wsA, external_id: "z" }
            : { connection_id: connA, workspace_id: wsA, date: "2026-11-02" };
      const ins = await a.from(t).insert(row);
      expect(ins.error?.code).toBe("42501");
      const upd = await a.from(t).update({ workspace_id: wsA }).eq("workspace_id", wsA);
      expect(upd.error?.code).toBe("42501");
      const del = await a.from(t).delete().eq("workspace_id", wsA);
      expect(del.error?.code).toBe("42501");
    }
    const { data } = await admin.from("connections").select("status").eq("id", connA).single();
    expect(data!.status).toBe("active");
  });

  it("giriş yapmamış (anon) istemci üç tablodan okuyamaz: boş ya da 42501", async () => {
    const anon = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    for (const t of ["connections", "content_items", "metrics_daily"]) {
      const { data, error } = await anon.from(t).select("id");
      if (error) expect(error.code).toBe("42501");
      else expect(data).toHaveLength(0);
    }
  });

  it("ikinci Instagram bağlantısı unique hatası verir", async () => {
    const { error } = await admin.from("connections").insert({ workspace_id: wsA, provider: "meta" });
    expect(error?.code).toBe("23505");
  });

  it("çocuk satır başka workspace'in bağlantısına yazılamaz", async () => {
    const { error } = await admin.from("content_items").insert({ connection_id: connB, workspace_id: wsA, external_id: "x" });
    expect(error?.code).toBe("23503");
  });

  it("runs.kind own_content_fetch kabul eder, bilinmeyeni reddeder", async () => {
    const ok = await admin.from("runs").insert({ workspace_id: wsA, kind: "own_content_fetch", status: "ok" });
    expect(ok.error).toBeNull();
    const bad = await admin.from("runs").insert({ workspace_id: wsA, kind: "nope", status: "ok" });
    expect(bad.error?.code).toBe("23514");
  });
});
