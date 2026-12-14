import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { runOwnContentFetch, type DueConnection } from "../service";

// Yerel Supabase gerekir (`supabase status -o env`); kapalıysa atlanır.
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

run("runOwnContentFetch (yerel DB, fixture)", () => {
  let admin: SupabaseClient;
  let userId = "";
  let ws = "";
  let conn: DueConnection;

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({
      email: `own-svc-${Date.now()}@example.test`, password: "pass-12345!", email_confirm: true,
    });
    if (error) throw error;
    userId = data.user.id;
    ws = (await admin.from("members").select("workspace_id").eq("user_id", userId).single()).data!.workspace_id;
    const ins = await admin.from("connections").insert({ workspace_id: ws, provider: "zernio", username: "demo", external_account_id: "acc_demo" }).select("*").single();
    if (ins.error) throw ins.error;
    conn = ins.data as DueConnection;
  });
  afterEach(() => {
    delete process.env.CONTENT_FIXTURE_SCENARIO;
  });
  afterAll(async () => {
    await admin.from("workspaces").delete().eq("id", ws);
    await admin.auth.admin.deleteUser(userId);
  });

  it("full: 19 gönderi (14 Reels), 30 günlük satır, skor yazılır, kilit açılır, runs ok", async () => {
    const res = await runOwnContentFetch(admin, conn);
    expect(res).toMatchObject({ ok: true, posts: 19, days: 30 });
    const { data: items } = await admin.from("content_items").select("media_type, outlier_ratio, engagement").eq("connection_id", conn.id);
    expect(items).toHaveLength(19);
    expect(items!.filter((i) => i.media_type === "REELS")).toHaveLength(14);
    expect(items!.filter((i) => Number(i.outlier_ratio) >= 2)).toHaveLength(1);
    const { count } = await admin.from("metrics_daily").select("*", { count: "exact", head: true }).eq("connection_id", conn.id);
    expect(count).toBe(30);
    const { data: c } = await admin.from("connections").select("status, locked_at, last_error, attempts, username").eq("id", conn.id).single();
    expect(c).toMatchObject({ status: "active", locked_at: null, last_error: null, attempts: 0, username: "atolyenova_demo" });
    const { data: runs } = await admin.from("runs").select("kind, status").eq("target_id", conn.id);
    expect(runs).toEqual([{ kind: "own_content_fetch", status: "ok" }]);
    // ikinci çekim aynı satırları günceller, çoğaltmaz
    await runOwnContentFetch(admin, conn);
    const again = await admin.from("content_items").select("*", { count: "exact", head: true }).eq("connection_id", conn.id);
    expect(again.count).toBe(19);
  });

  it("kilitliyken busy; bayat kilit çözülür", async () => {
    await admin.from("connections").update({ locked_at: new Date().toISOString() }).eq("id", conn.id);
    expect(await runOwnContentFetch(admin, conn)).toEqual({ ok: false, code: "busy" });
    await admin.from("connections").update({ locked_at: new Date(Date.now() - 6 * 60_000).toISOString() }).eq("id", conn.id);
    expect((await runOwnContentFetch(admin, conn)).ok).toBe(true);
  });

  it("addon: hata KODU last_error ve runs.error'a yazılır, yeniden deneme planlanır", async () => {
    process.env.CONTENT_FIXTURE_SCENARIO = "addon";
    const res = await runOwnContentFetch(admin, conn);
    expect(res).toEqual({ ok: false, code: "addon_required" });
    const { data: c } = await admin.from("connections").select("status, last_error, attempts, locked_at, next_run_at").eq("id", conn.id).single();
    expect(c).toMatchObject({ status: "error", last_error: "addon_required", attempts: 1, locked_at: null });
    const wait = Date.parse(c!.next_run_at) - Date.now();
    expect(wait).toBeGreaterThan(14 * 60_000);
    expect(wait).toBeLessThan(16 * 60_000);
    const { data: runs } = await admin.from("runs").select("error").eq("target_id", conn.id).eq("status", "error");
    expect(runs).toEqual([{ error: "addon_required" }]);
  });
});
