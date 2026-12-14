import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runDueContent } from "../due";

function localEnv(): Record<string, string> | null {
  try {
    const out = execSync("supabase status -o env", { stdio: ["ignore", "pipe", "ignore"], timeout: 20000 }).toString();
    const env: Record<string, string> = {};
    for (const line of out.split("\n")) {
      const m = line.match(/^(\w+)="?(.*?)"?$/);
      if (m) env[m[1]] = m[2];
    }
    return env.API_URL && env.SERVICE_ROLE_KEY ? env : null;
  } catch {
    return null;
  }
}
const env = localEnv();
const run = env ? describe : describe.skip;

run("run-due: kendi içerik döngüsü (yerel DB)", () => {
  let admin: SupabaseClient;
  let userId = "";
  let ws = "";
  let connId = "";
  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `due-${Date.now()}@example.test`, password: "pass-12345!", email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    ws = (await admin.from("members").select("workspace_id").eq("user_id", userId).single()).data!.workspace_id;
    const ins = await admin
      .from("connections")
      .insert({ workspace_id: ws, provider: "zernio", username: "demo", external_account_id: "acc_demo", next_run_at: new Date(Date.now() - 60_000).toISOString() })
      .select("id")
      .single();
    connId = ins.data!.id;
  });
  afterAll(async () => {
    await admin.from("workspaces").delete().eq("id", ws);
    await admin.auth.admin.deleteUser(userId);
  });

  it("vadesi gelen bağlantı çekilir; çekimden sonra vadesi gelmez", async () => {
    const counts = await runDueContent(admin, { workspaceId: ws });
    expect(counts).toEqual({ due: 1, ok: 1, failed: 0, skipped: 0 });
    const { data: runs } = await admin.from("runs").select("kind, status").eq("target_id", connId);
    expect(runs).toEqual([{ kind: "own_content_fetch", status: "ok" }]);
    const { data: c } = await admin.from("connections").select("next_run_at").eq("id", connId).single();
    expect(Date.parse(c!.next_run_at) - Date.now()).toBeGreaterThan(23 * 3_600_000);
    expect(await runDueContent(admin, { workspaceId: ws })).toMatchObject({ due: 0 });
  });

  it("kilitli ya da kopmuş bağlantı seçilmez", async () => {
    await admin.from("connections").update({ next_run_at: new Date(Date.now() - 1000).toISOString(), locked_at: new Date().toISOString() }).eq("id", connId);
    expect(await runDueContent(admin, { workspaceId: ws })).toMatchObject({ due: 0 });
    await admin.from("connections").update({ locked_at: null, status: "disconnected" }).eq("id", connId);
    expect(await runDueContent(admin, { workspaceId: ws })).toMatchObject({ due: 0 });
  });
});

// Rota: veritabanı sahte (paylaşılan yerel DB'deki başka testlerin satırlarına dokunmaz).
describe("run-due rotası", () => {
  it("401 yetkisiz; yetkili yanıt competitors + content + eski üst düzey alanlar", async () => {
    vi.resetModules();
    process.env.CRON_SECRET = "due-test-secret";
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "lte", "neq", "order", "limit", "or"]) chain[m] = () => chain;
    chain.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => chain }) }));
    const { POST } = await import("@/app/api/cron/run-due/route");
    expect((await POST(new Request("http://x.test/api/cron/run-due", { method: "POST" }))).status).toBe(401);
    const res = await POST(new Request("http://x.test/api/cron/run-due", { method: "POST", headers: { Authorization: "Bearer due-test-secret" } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.competitors).toEqual({ due: 0, ok: 0, failed: 0, skipped: 0 });
    expect(body.content).toEqual({ due: 0, ok: 0, failed: 0, skipped: 0 });
    expect(body.skipped).toBe(0);
    vi.doUnmock("@/lib/supabase/admin");
  });
});
