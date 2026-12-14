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
const IG = ["ig_accounts", "ig_posts", "ig_follower_series"] as const;

run("Rakip v2 RLS", () => {
  const stamp = Date.now();
  const igName = `rlsv2_${stamp}`.slice(0, 30);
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
    ({ c: a, ws: wsA } = await signIn(`rv2-a-${stamp}@example.test`));
    ({ c: b, ws: wsB } = await signIn(`rv2-b-${stamp}@example.test`));
    expect((await admin.from("ig_accounts").insert({ username: igName, followers: 5000 })).error).toBeNull();
    expect((await admin.from("ig_posts").insert({ username: igName, external_id: `${igName}-1`, format: "reels", likes: null })).error).toBeNull();
    expect((await admin.from("ig_follower_series").insert({ username: igName, observed_on: "2026-11-01", followers: 5000 })).error).toBeNull();
    for (const ws of [wsA, wsB]) {
      const c = await admin.from("competitor_candidates").insert({ workspace_id: ws, username: `cand_${ws.slice(0, 8)}`, score: 0.7, grp: "similar", reasons: [{ key: "keywords" }] });
      if (c.error) throw c.error;
      const u = await admin.from("usage_monthly").insert({ workspace_id: ws, month: "2026-11-01", apify_usd: 0.4, estimated: true });
      if (u.error) throw u.error;
    }
  });

  afterAll(async () => {
    await admin.from("ig_accounts").delete().eq("username", igName); // posts + seri zincirleme
    for (const ws of [wsA, wsB]) if (ws) await admin.from("workspaces").delete().eq("id", ws);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it("istemci ig_* tablolarını okuyamaz (izin hatası ya da 0 satır) ve yazamaz", async () => {
    for (const t of IG) {
      const { data, error } = await a.from(t).select("*");
      if (error) expect(error.code).toBe("42501");
      else expect(data).toHaveLength(0);
      const ins = await a.from(t).insert(t === "ig_accounts" ? { username: "x_y" } : {});
      expect(ins.error?.code).toBe("42501");
      const del = await a.from(t).delete().neq("username", "");
      expect(del.error?.code).toBe("42501");
    }
    const anon = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    for (const t of IG) {
      const { data, error } = await anon.from(t).select("*");
      if (error) expect(error.code).toBe("42501");
      else expect(data).toHaveLength(0);
    }
    const { data } = await admin.from("ig_accounts").select("followers").eq("username", igName).single();
    expect(data!.followers).toBe(5000);
  });

  it("A kendi aday ve kullanımını görür; B, A'nınkini göremez", async () => {
    for (const t of ["competitor_candidates", "usage_monthly"]) {
      const own = await a.from(t).select("workspace_id");
      expect(own.data).toHaveLength(1);
      expect(own.data![0].workspace_id).toBe(wsA);
      const cross = await b.from(t).select("workspace_id").eq("workspace_id", wsA);
      expect(cross.data).toHaveLength(0);
    }
  });

  it("istemci aday status/kullanım güncelleyemez, insert/delete yapamaz", async () => {
    const upd = await a.from("competitor_candidates").update({ status: "accepted" }).eq("workspace_id", wsA);
    expect(upd.error?.code).toBe("42501");
    const ins = await a.from("competitor_candidates").insert({ workspace_id: wsA, username: "yeni", score: 1, grp: "target" });
    expect(ins.error?.code).toBe("42501");
    const del = await a.from("competitor_candidates").delete().eq("workspace_id", wsA);
    expect(del.error?.code).toBe("42501");
    for (const op of [
      a.from("usage_monthly").update({ apify_usd: 0 }).eq("workspace_id", wsA),
      a.from("usage_monthly").insert({ workspace_id: wsA, month: "2026-12-01" }),
      a.from("usage_monthly").delete().eq("workspace_id", wsA),
    ]) expect((await op).error?.code).toBe("42501");
    const { data } = await admin.from("competitor_candidates").select("status").eq("workspace_id", wsA).single();
    expect(data!.status).toBe("suggested");
    const { data: u } = await admin.from("usage_monthly").select("apify_usd").eq("workspace_id", wsA).single();
    expect(Number(u!.apify_usd)).toBe(0.4);
  });

  it("aday durumu ve aynı ad için unique", async () => {
    const dup = await admin.from("competitor_candidates").insert({ workspace_id: wsA, username: `cand_${wsA.slice(0, 8)}`, score: 0.1, grp: "target" });
    expect(dup.error?.code).toBe("23505");
    const bad = await admin.from("competitor_candidates").update({ status: "x" }).eq("workspace_id", wsA);
    expect(bad.error?.code).toBe("23514");
  });

  it("yeni rakip sütunları: istemci source/realness yazamaz; 'auto' sıklık ve 5 rakip tetikleyicisi çalışır", async () => {
    const withSource = await a.from("competitors").insert({ workspace_id: wsA, username: "kaynak_1", frequency: "auto", source: "suggested" });
    expect(withSource.error?.code).toBe("42501");
    const withReal = await a.from("competitors").insert({ workspace_id: wsA, username: "kaynak_1", realness: 99 });
    expect(withReal.error?.code).toBe("42501");
    // Y1 (0015): istemci hiçbir sıklıkla doğrudan rakip ekleyemez (cron kapısız ücretli çekerdi); ekleme yalnız service rolüyle.
    for (const frequency of ["auto", "weekly", "daily"]) {
      const r = await a.from("competitors").insert({ workspace_id: wsA, username: "rk_istemci", frequency });
      expect(r.error?.code).toBe("42501");
    }
    expect((await a.from("competitors").insert({ workspace_id: wsA, username: "rk_istemci" })).error?.code).toBe("42501");
    for (let i = 1; i <= 5; i++) {
      const r = await admin.from("competitors").insert({ workspace_id: wsA, username: `rk_${i}`, frequency: "weekly" });
      expect(r.error).toBeNull();
    }
    // Service rolü 'auto' yazabilir.
    expect((await admin.from("competitors").update({ frequency: "auto" }).eq("workspace_id", wsA).eq("username", "rk_1")).error).toBeNull();
    const sixth = await admin.from("competitors").insert({ workspace_id: wsA, username: "rk_6" });
    expect(sixth.error?.message).toContain("competitor limit reached");
    const { data } = await admin.from("competitors").select("source, realness, realness_low_conf, frequency").eq("username", "rk_1").eq("workspace_id", wsA).single();
    expect(data).toEqual({ source: "manual", realness: null, realness_low_conf: false, frequency: "auto" });
    // Bileşik FK: başka workspace'in rakibine gönderi yazılamaz.
    const { data: ca } = await admin.from("competitors").select("id").eq("workspace_id", wsA).limit(1).single();
    const cross = await admin.from("competitor_posts").insert({ competitor_id: ca!.id, workspace_id: wsB, external_id: "x-ws" });
    expect(cross.error?.code).toBe("23503");
    const upd = await a.from("competitors").update({ realness: 100 }).eq("workspace_id", wsA);
    expect(upd.error?.code).toBe("42501");
  });

  it("competitor_posts yeni sütunlar: service yazar, istemci yazamaz; runs.kind birleşik", async () => {
    const { data: c } = await admin.from("competitors").select("id").eq("workspace_id", wsA).limit(1).single();
    const ok = await admin.from("competitor_posts").insert({
      competitor_id: c!.id, workspace_id: wsA, external_id: "p1", format: "reels", z: 3.2, reach: 0.4, quality: 0.5,
      rank_score: 0.6, realness: 80, is_outlier: true, flags: ["low_conf"],
    });
    expect(ok.error).toBeNull();
    const own = await a.from("competitor_posts").select("is_outlier, flags, realness").eq("workspace_id", wsA);
    expect(own.data).toEqual([{ is_outlier: true, flags: ["low_conf"], realness: 80 }]);
    const upd = await a.from("competitor_posts").update({ is_outlier: false }).eq("workspace_id", wsA);
    expect(upd.error?.code).toBe("42501");
    for (const kind of ["profile_draft", "competitor_discovery", "competitor_fetch", "own_content_fetch"]) {
      expect((await admin.from("runs").insert({ workspace_id: wsA, kind, status: "ok" })).error).toBeNull();
    }
    expect((await admin.from("runs").insert({ workspace_id: wsA, kind: "nope", status: "ok" })).error?.code).toBe("23514");
  });

  it("5 rakip sınırı eşzamanlı eklemede de tutar (advisory lock)", async () => {
    const w = (await admin.from("workspaces").insert({ name: "limit-race" }).select("id").single()).data!.id as string;
    try {
      const res = await Promise.all(Array.from({ length: 10 }, (_, i) => admin.from("competitors").insert({ workspace_id: w, username: `yaris_${i}` })));
      expect(res.filter((r) => !r.error)).toHaveLength(5);
      expect(res.filter((r) => r.error).every((r) => r.error!.message.includes("competitor limit reached"))).toBe(true);
    } finally {
      await admin.from("workspaces").delete().eq("id", w);
    }
  });
});
