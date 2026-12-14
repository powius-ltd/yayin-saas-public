import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Yerel Supabase gerekir (anahtarlar `supabase status -o env`'den; .env okunmaz). Yığın kapalıysa atlanır.
// Desen: competitors/__tests__/rls-v2.test.ts.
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
const hash = (c: string) => c.repeat(64);

run("Satış RLS", () => {
  const stamp = Date.now();
  let admin: SupabaseClient, a: SupabaseClient, b: SupabaseClient;
  const users: string[] = [];
  let wsA = "", wsB = "", rowA = "";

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

  const sale = (ws: string, h: string) => ({
    workspace_id: ws, tarih: new Date().toISOString(), email_lower: "buyer@example.com", tutar: 49, para_birimi: "USD", kaynak_sablon: "manual", satir_ozeti: h,
  });

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    ({ c: a, ws: wsA } = await signIn(`sales-a-${stamp}@example.test`));
    ({ c: b, ws: wsB } = await signIn(`sales-b-${stamp}@example.test`));
    const { data, error } = await admin.from("sales_rows").insert(sale(wsA, hash("a"))).select("id").single();
    if (error) throw error;
    rowA = data.id;
    expect((await admin.from("sales_rows").insert(sale(wsB, hash("b")))).error).toBeNull();
  });

  afterAll(async () => {
    for (const ws of [wsA, wsB]) if (ws) await admin.from("workspaces").delete().eq("id", ws); // satışlar zincirleme
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it("üye yalnız kendi satışını görür", async () => {
    const { data } = await a.from("sales_rows").select("workspace_id");
    expect(data).toHaveLength(1);
    expect(data![0].workspace_id).toBe(wsA);
    const cross = await b.from("sales_rows").select("id").eq("id", rowA);
    expect(cross.data).toHaveLength(0);
  });

  it("istemci satış yazamaz, değiştiremez, silemez (kendi workspace'inde de)", async () => {
    for (const ws of [wsA, wsB]) {
      const ins = await a.from("sales_rows").insert(sale(ws, hash("c")));
      expect(ins.error?.code).toBe("42501");
    }
    const upd = await b.from("sales_rows").update({ tutar: 1 }).eq("id", rowA);
    expect(upd.error?.code).toBe("42501");
    const del = await b.from("sales_rows").delete().eq("id", rowA);
    expect(del.error?.code).toBe("42501");
    const still = await admin.from("sales_rows").select("tutar").eq("id", rowA).single();
    expect(Number(still.data!.tutar)).toBe(49);
  });

  it("sales_daily başka workspace'i toplamaz; anon çağıramaz", async () => {
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const own = await a.rpc("sales_daily", { p_workspace: wsA, p_since: since });
    expect(own.error).toBeNull();
    expect(own.data).toHaveLength(1);
    expect(Number(own.data![0].adet)).toBe(1);
    const cross = await a.rpc("sales_daily", { p_workspace: wsB, p_since: since });
    expect(cross.data ?? []).toHaveLength(0);
    const anon = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    const res = await anon.rpc("sales_daily", { p_workspace: wsA, p_since: since });
    expect(res.error?.code).toBe("42501");
  });

  it("aynı satır özeti ikinci kez eklenmez", async () => {
    const dup = await admin.from("sales_rows").insert(sale(wsA, hash("a")));
    expect(dup.error?.code).toBe("23505");
  });
});
