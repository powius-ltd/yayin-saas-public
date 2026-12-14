import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DOKUM_DAYS } from "../config";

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
const sc = (s: string) => `RLS${s}${Date.now().toString(36)}`.slice(0, 40);

run("Video analizi RLS (0011)", () => {
  const stamp = Date.now();
  const cacheKey = sc("c");
  let admin: SupabaseClient, a: SupabaseClient, b: SupabaseClient;
  const users: string[] = [];
  let wsA = "", wsB = "", postA = "", itemA = "", jobA = "";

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
  const ok = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const r = await p;
    if (r.error) throw new Error(r.error.message);
  };

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    ({ c: a, ws: wsA } = await signIn(`an-a-${stamp}@example.test`));
    ({ c: b, ws: wsB } = await signIn(`an-b-${stamp}@example.test`));
    const comp = await admin.from("competitors").insert({ workspace_id: wsA, username: `an_${stamp}`.slice(0, 30) }).select("id").single();
    const cp = await admin.from("competitor_posts").insert({ competitor_id: comp.data!.id, workspace_id: wsA, external_id: `e${stamp}`, permalink: `https://www.instagram.com/reel/${cacheKey}/`, media_type: "VIDEO" }).select("id").single();
    postA = cp.data!.id;
    const conn = await admin.from("connections").insert({ workspace_id: wsA, provider: "zernio" }).select("id").single();
    const ci = await admin.from("content_items").insert({ connection_id: conn.data!.id, workspace_id: wsA, external_id: `o${stamp}`, media_type: "REELS" }).select("id").single();
    itemA = ci.data!.id;
    await ok(admin.from("post_analysis").insert({ shortcode: cacheKey, prompt_v: 1, model_v: "fixture-v1", format: "reels", durum: "tam", card: { v: 1 } }));
    const j = await admin.from("analysis_jobs").insert({ workspace_id: wsA, source: "competitor", competitor_post_id: postA, shortcode: cacheKey, format: "reels", trigger: "manual" }).select("id").single();
    if (j.error) throw new Error(j.error.message);
    jobA = j.data!.id;
    await ok(admin.from("usage_monthly").insert({ workspace_id: wsA, month: "2026-11-01", analyses: 3 }));
  });

  afterAll(async () => {
    await admin.from("post_analysis").delete().eq("shortcode", cacheKey);
    for (const ws of [wsA, wsB]) if (ws) await admin.from("workspaces").delete().eq("id", ws); // iş, rakip, bağlantı zincirleme
    for (const id of users) await admin.auth.admin.deleteUser(id);
  });

  it("istemci ve anon post_analysis'i okuyamaz/yazamaz", async () => {
    const anon = createClient(env!.API_URL, env!.ANON_KEY, { auth: { persistSession: false } });
    for (const c of [a, anon]) {
      const { data, error } = await c.from("post_analysis").select("*");
      if (error) expect(error.code).toBe("42501");
      else expect(data).toHaveLength(0);
    }
    expect((await a.from("post_analysis").insert({ shortcode: "x", prompt_v: 1, model_v: "m", format: "reels", durum: "tam", card: {} })).error?.code).toBe("42501");
    expect((await a.from("post_analysis").update({ durum: "kismi" }).eq("shortcode", cacheKey)).error?.code).toBe("42501");
    expect((await a.from("post_analysis").delete().eq("shortcode", cacheKey)).error?.code).toBe("42501");
    const { data } = await admin.from("post_analysis").select("durum").eq("shortcode", cacheKey).single();
    expect(data!.durum).toBe("tam");
  });

  it("0013 döküm sütunu: yalnız service yazar/okur; biçim kısıtı (nesne + segmentler dizisi)", async () => {
    const dokum = { dil: "tur", kaynak: "stt", segmentler: [{ bas: 0, bit: 1.2, metin: "Merhaba." }] };
    await ok(admin.from("post_analysis").update({ dokum }).eq("shortcode", cacheKey));
    expect((await admin.from("post_analysis").select("dokum").eq("shortcode", cacheKey).single()).data!.dokum).toEqual(dokum);
    expect((await admin.from("post_analysis").update({ dokum: [1] }).eq("shortcode", cacheKey)).error?.code).toBe("23514");
    expect((await admin.from("post_analysis").update({ dokum: { segmentler: "x" } }).eq("shortcode", cacheKey)).error?.code).toBe("23514");
    const r = await a.from("post_analysis").select("dokum");
    if (r.error) expect(r.error.code).toBe("42501");
    else expect(r.data).toHaveLength(0);
    expect((await a.from("post_analysis").update({ dokum: null }).eq("shortcode", cacheKey)).error?.code).toBe("42501");
  });

  it("A kendi işini görür; B, A'nın işini göremez", async () => {
    const own = await a.from("analysis_jobs").select("id, workspace_id");
    expect(own.data!.map((r) => r.id)).toEqual([jobA]);
    const cross = await b.from("analysis_jobs").select("id").eq("id", jobA);
    expect(cross.data).toHaveLength(0);
  });

  it("istemci iş insert/update/delete yapamaz", async () => {
    const row = { workspace_id: wsA, source: "own", content_item_id: itemA, shortcode: sc("i"), format: "reels", trigger: "manual" };
    expect((await a.from("analysis_jobs").insert(row)).error?.code).toBe("42501");
    expect((await b.from("analysis_jobs").insert({ ...row, workspace_id: wsB })).error?.code).toBe("42501");
    expect((await a.from("analysis_jobs").update({ status: "done" }).eq("id", jobA)).error?.code).toBe("42501");
    expect((await a.from("analysis_jobs").delete().eq("id", jobA)).error?.code).toBe("42501");
    const { data } = await admin.from("analysis_jobs").select("status").eq("id", jobA).single();
    expect(data!.status).toBe("queued");
  });

  it("source ↔ FK kontrolü: own + competitor_post_id, iki FK dolu, ikisi boş reddedilir", async () => {
    const base = { workspace_id: wsA, shortcode: sc("f"), format: "reels", trigger: "manual" };
    const bad = [
      { ...base, source: "own", competitor_post_id: postA },
      { ...base, source: "competitor", content_item_id: itemA },
      { ...base, source: "own", content_item_id: itemA, competitor_post_id: postA },
      { ...base, source: "competitor" },
    ];
    for (const r of bad) expect((await admin.from("analysis_jobs").insert(r)).error?.code).toBe("23514");
    const good = await admin.from("analysis_jobs").insert({ ...base, source: "own", content_item_id: itemA });
    expect(good.error).toBeNull();
  });

  it("bileşik FK (0012): iş başka workspace'in gönderisine bağlanamaz", async () => {
    const base = { shortcode: sc("x"), format: "reels", trigger: "manual" };
    const comp = await admin.from("analysis_jobs").insert({ ...base, workspace_id: wsB, source: "competitor", competitor_post_id: postA });
    expect(comp.error?.code).toBe("23503");
    const own = await admin.from("analysis_jobs").insert({ ...base, workspace_id: wsB, source: "own", content_item_id: itemA });
    expect(own.error?.code).toBe("23503");
  });

  it("aynı workspace'te aynı shortcode tek iş; durum ve tetikleyici sözlüğü", async () => {
    const dup = await admin.from("analysis_jobs").insert({ workspace_id: wsA, source: "competitor", competitor_post_id: postA, shortcode: cacheKey, format: "reels", trigger: "auto" });
    expect(dup.error?.code).toBe("23505");
    expect((await admin.from("analysis_jobs").update({ status: "bogus" }).eq("id", jobA)).error?.code).toBe("23514");
    expect((await admin.from("analysis_jobs").update({ trigger: "bogus" }).eq("id", jobA)).error?.code).toBe("23514");
  });

  it("usage_monthly.analyses: A görür, istemci yazamaz; kota fonksiyonları istemciye kapalı", async () => {
    const { data } = await a.from("usage_monthly").select("analyses").eq("month", "2026-11-01").single();
    expect(data!.analyses).toBe(3);
    expect((await a.from("usage_monthly").update({ analyses: 0 }).eq("workspace_id", wsA)).error?.code).toBe("42501");
    expect((await a.rpc("analysis_quota_reserve", { p_ws: wsA, p_month: "2026-11-01", p_limit: 40 })).error?.code).toBe("42501");
    expect((await a.rpc("analysis_quota_release", { p_ws: wsA, p_month: "2026-11-01" })).error?.code).toBe("42501");
  });

  it("kota ayırma atomik: sınıra kadar true, sonra false; bırakma 0'ın altına inmez", async () => {
    const m = "2026-10-01";
    for (let i = 0; i < 2; i++) expect((await admin.rpc("analysis_quota_reserve", { p_ws: wsB, p_month: m, p_limit: 2 })).data).toBe(true);
    expect((await admin.rpc("analysis_quota_reserve", { p_ws: wsB, p_month: m, p_limit: 2 })).data).toBe(false);
    const par = await Promise.all(Array.from({ length: 5 }, () => admin.rpc("analysis_quota_reserve", { p_ws: wsA, p_month: "2026-09-01", p_limit: 3 })));
    expect(par.filter((r) => r.data === true)).toHaveLength(3);
    for (let i = 0; i < 4; i++) await admin.rpc("analysis_quota_release", { p_ws: wsB, p_month: m });
    const { data } = await admin.from("usage_monthly").select("analyses").eq("workspace_id", wsB).eq("month", m).single();
    expect(data!.analyses).toBe(0);
  });

  it("runs.kind: eski değerler ve post_analysis kabul, bilinmeyen reddedilir", async () => {
    for (const kind of ["competitor_fetch", "own_content_fetch", "profile_draft", "competitor_discovery", "post_analysis"]) {
      expect((await admin.from("runs").insert({ workspace_id: wsA, kind, status: "ok" })).error).toBeNull();
    }
    expect((await admin.from("runs").insert({ workspace_id: wsA, kind: "bogus", status: "ok" })).error?.code).toBe("23514");
  });

  it("döküm 90 gün (0014): 91 günlük NULL'lanır, 89 günlük kalır; kart kalır; istemci çağıramaz", async () => {
    const day = 86400000;
    const dk = { dil: "tr", kaynak: "stt", segmentler: [] };
    const ks = [sc("d91"), sc("d89")];
    try {
      for (const [i, g] of [91, 89].entries()) {
        await ok(admin.from("post_analysis").insert({ shortcode: ks[i], prompt_v: 1, model_v: "fx", format: "reels", durum: "tam", card: { v: 2 }, dokum: dk, dokum_at: new Date(Date.now() - g * day).toISOString() }));
      }
      await ok(admin.rpc("purge_old_dokum"));
      const { data } = await admin.from("post_analysis").select("shortcode, dokum, card").in("shortcode", ks);
      const by = Object.fromEntries(data!.map((r) => [r.shortcode, r]));
      expect(by[ks[0]].dokum).toBeNull();
      expect(by[ks[0]].card).toEqual({ v: 2 });
      expect(by[ks[1]].dokum).not.toBeNull();
      expect((await a.rpc("purge_old_dokum")).error?.code).toBe("42501");
      expect(readFileSync("supabase/migrations/0014_dokum_90gun.sql", "utf8")).toContain(`p_gun int default ${DOKUM_DAYS}`);
    } finally {
      await admin.from("post_analysis").delete().in("shortcode", ks);
    }
  });
});
