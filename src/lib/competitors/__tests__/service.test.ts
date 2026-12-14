import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyze, runCompetitorFetch, type DueCompetitor } from "../service";
import { apifyFixtureProfiles } from "../apify-fixture";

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
describe("satış sinyali bayrağı", () => {
  it("CTA'lı açıklama sales_signal alır; sıra ve gerçeklik değişmez", async () => {
    const acc = (await apifyFixtureProfiles.fetchProfiles(["atolyenova"])).accounts["atolyenova"];
    const c: DueCompetitor = { id: "c", workspace_id: "w", username: "atolyenova", frequency: "weekly", attempts: 0 };
    const now = new Date();
    const plain = { ...acc, posts: acc.posts.map((p) => ({ ...p, caption: "Bugün hava güzel" })) };
    const cta = { ...acc, posts: acc.posts.map((p, i) => ({ ...p, caption: i % 2 ? "Başvuru için DM at" : "Bugün hava güzel" })) };
    const a = analyze(c, plain, [], now).rows;
    const b = analyze(c, cta, [], now).rows;
    expect(a.some((r) => r.flags.includes("sales_signal"))).toBe(false);
    expect(b.filter((r) => r.flags.includes("sales_signal"))).toHaveLength(6);
    expect(b.map((r) => [r.rank_score, r.realness])).toEqual(a.map((r) => [r.rank_score, r.realness]));
  });
});

const NAMES = ["atolyenova", "sisik.hesap", "gizli.hesap", "demo.koc"];

(env ? describe : describe.skip)("runCompetitorFetch v2 (yerel DB, fixture)", () => {
  let admin: SupabaseClient;
  let ws = "";
  const DAY = 86_400_000;

  async function add(username: string, frequency: DueCompetitor["frequency"] = "weekly"): Promise<DueCompetitor> {
    const { data, error } = await admin.from("competitors").insert({ workspace_id: ws, username, frequency }).select("id, workspace_id, username, frequency, attempts").single();
    if (error) throw error;
    return data as DueCompetitor;
  }
  const posts = async (id: string) => (await admin.from("competitor_posts").select("*").eq("competitor_id", id)).data ?? [];

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    await admin.from("ig_accounts").delete().in("username", NAMES); // temiz önbellek
    const { data, error } = await admin.from("workspaces").insert({ name: "svc-test" }).select("id").single();
    if (error) throw error;
    ws = data.id;
  });
  afterAll(async () => {
    await admin.from("workspaces").delete().eq("id", ws);
    await admin.from("ig_accounts").delete().in("username", NAMES);
  });

  it("atolyenova: 12 gönderi, ≥1 öne çıkan, gerçeklik dolu, izdüşüm sütunları", async () => {
    const c = await add("atolyenova");
    expect(await runCompetitorFetch(admin, c)).toMatchObject({ ok: true, posts: 12 });
    const rows = await posts(c.id);
    expect(rows).toHaveLength(12);
    expect(rows.filter((r) => r.is_outlier).length).toBeGreaterThanOrEqual(1);
    expect(rows.every((r) => r.realness != null && r.format && Array.isArray(r.flags))).toBe(true);
    const top = rows.find((r) => r.is_outlier)!;
    expect(Number(top.outlier_ratio)).toBeGreaterThanOrEqual(2); // medyan kat
    const { data: row } = await admin.from("competitors").select("realness, realness_low_conf, realness_parts, status, followers_count").eq("id", c.id).single();
    expect(row).toMatchObject({ status: "ok", followers_count: 18420 });
    expect(row!.realness).toBeGreaterThanOrEqual(45);
    expect(row!.realness_parts).toHaveProperty("s1");
    // gizli beğeni (index 4): sıralamada tabanda yok, gönderi yine listelenir
    expect(rows.some((r) => r.like_count === 0)).toBe(true);
  });

  it("sisik.hesap (tohumlu sıçrama serisi): realness < 45", async () => {
    const day = (d: number) => new Date(Date.now() - d * DAY).toISOString().slice(0, 10);
    await admin.from("ig_accounts").upsert({ username: "sisik.hesap", followers: 5000, last_fetched_at: new Date(Date.now() - 30 * DAY).toISOString() });
    await admin.from("ig_follower_series").insert([5000, 5050, 5100, 11000].map((f, i) => ({ username: "sisik.hesap", observed_on: day(4 - i), followers: f })));
    const c = await add("sisik.hesap");
    expect(await runCompetitorFetch(admin, c)).toMatchObject({ ok: true });
    const { data: row } = await admin.from("competitors").select("realness").eq("id", c.id).single();
    expect(row!.realness).toBeLessThan(45);
  });

  it("auto sıklık: sonraki çalışma son gönderi yaşına göre", async () => {
    const c = await add("demo.koc", "auto");
    const before = Date.now();
    expect(await runCompetitorFetch(admin, c)).toMatchObject({ ok: true });
    const { data: row } = await admin.from("competitors").select("next_run_at").eq("id", c.id).single();
    const days = (new Date(row!.next_run_at).getTime() - before) / DAY;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1); // fixture son gönderi ≤7 gün
  });

  it("gizli/bulunamayan hesap not_public; kilit bırakılır, runs'a yalnız kod yazılır", async () => {
    const c = await add("gizli.hesap");
    expect(await runCompetitorFetch(admin, c)).toEqual({ ok: false, code: "not_public" });
    const { data: row } = await admin.from("competitors").select("status, attempts, last_error, locked_at").eq("id", c.id).single();
    expect(row).toMatchObject({ status: "error", attempts: 1, last_error: "not_public", locked_at: null });
    const { data: run } = await admin.from("runs").select("error").eq("target_id", c.id).single();
    expect(run!.error).toMatch(/^not_public: /);
  });

  it("3 ardışık bulunamadı: rakip paused (kod last_error'da), cron seçmez; Şimdi çek başarılıysa açılır", async () => {
    const c = await add("yok_paused");
    expect(await runCompetitorFetch(admin, { ...c, attempts: 2 })).toEqual({ ok: false, code: "not_public" });
    const { data: row } = await admin.from("competitors").select("status, last_error, next_run_at").eq("id", c.id).single();
    expect(row).toMatchObject({ status: "paused", last_error: "not_public" });
    expect(new Date(row!.next_run_at).getTime()).toBeGreaterThan(Date.now() + 300 * DAY);
    const { data: due } = await admin.from("competitors").select("id").eq("id", c.id).not("status", "in", "(running,paused)").lte("next_run_at", new Date(Date.now() + 400 * DAY).toISOString());
    expect(due).toHaveLength(0);
  });

  it("aynı anda ikinci çağrı busy", async () => {
    const { data } = await admin.from("competitors").select("id, workspace_id, username, frequency, attempts").eq("workspace_id", ws).eq("username", "atolyenova").single();
    const [a, b] = await Promise.all([runCompetitorFetch(admin, data as DueCompetitor), runCompetitorFetch(admin, data as DueCompetitor)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect([a, b].find((r) => !r.ok)).toEqual({ ok: false, code: "busy" });
  });
});
