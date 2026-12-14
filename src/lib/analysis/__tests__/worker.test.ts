import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { monthKey } from "@/lib/billing/usage";
import { enqueueAuto, enqueueManual } from "../enqueue";
import { claimNext, makeHeartbeat, runWorker } from "../worker";
import { addCompetitorPost, addOwnItem, cleanup, localEnv, makeWorkspace, type TestWs } from "./helpers/db";

const env = localEnv();
const run = env ? describe : describe.skip;
const stamp = Date.now().toString(36);
const shortcodes: string[] = [];
const sc = (s: string) => {
  const c = `WK${s}${stamp}`;
  shortcodes.push(c);
  return c;
};

// Eylem testi: oturumlu istemci = oturum açmış kullanıcı (şimdilik A); admin gerçek service rolü.
let sessionClient: SupabaseClient | null = null;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sessionClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } }) }));

run("analiz işçisi + eylem (yerel DB, sahte medya/model)", () => {
  let admin: SupabaseClient;
  let A: TestWs, B: TestWs;
  const month = monthKey(new Date());
  const jobs = async (ws: string) => ((await admin.from("analysis_jobs").select("id, shortcode, status, trigger, format, source, attempts").eq("workspace_id", ws)).data ?? []) as { id: string; shortcode: string; status: string; trigger: string; format: string; source: string; attempts: number }[];

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    A = await makeWorkspace(admin, env!, `wk-a-${stamp}@example.test`);
    B = await makeWorkspace(admin, env!, `wk-b-${stamp}@example.test`);
  }, 60_000);
  afterAll(async () => {
    await cleanup(admin, [A, B].filter(Boolean), shortcodes);
  });

  it("eylem: başka workspace gönderisi → auth; oturumsuz → auth; çift istek tek iş", async () => {
    const { requestAnalysis } = await import("@/app/analysis-actions");
    const s = sc("act");
    const post = await addCompetitorPost(admin, A.ws, s);
    sessionClient = B.client;
    expect(await requestAnalysis("competitor", post)).toEqual({ ok: false, error: "auth" });
    expect(await requestAnalysis("own", post)).toEqual({ ok: false, error: "auth" }); // yanlış kaynak: gönderi orada yok
    expect(await requestAnalysis("bogus", post)).toEqual({ ok: false, error: "unsupported" });
    expect(await jobs(A.ws)).toHaveLength(0);
    sessionClient = A.client;
    const r1 = await requestAnalysis("competitor", post);
    const r2 = await requestAnalysis("competitor", post);
    expect(r1).toMatchObject({ ok: true, existing: false });
    expect(r2).toMatchObject({ ok: true, existing: true });
    expect((r2 as { jobId: string }).jobId).toBe((r1 as { jobId: string }).jobId);
    const list = await jobs(A.ws);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ trigger: "manual", status: "queued", source: "competitor" });
    // servis katmanı: gönderiyle uyuşmayan workspace reddedilir
    expect(await enqueueManual(admin, { source: "competitor", postId: post, workspaceId: B.ws })).toEqual({ ok: false, error: "auth" });
  }, 60_000);

  it("süpürme: iki kaynaktan auto iş açar (biçim doğru), tekrar açmaz, %80'de açmaz", async () => {
    const own = await addOwnItem(admin, A.ws, sc("own"), "REELS", { outlier_ratio: 2.5 });
    await addOwnItem(admin, A.ws, sc("low"), "REELS", { outlier_ratio: 1.2 });
    await addCompetitorPost(admin, A.ws, sc("out"), "CAROUSEL_ALBUM", { is_outlier: true });
    await addCompetitorPost(admin, A.ws, sc("no"), "VIDEO", { is_outlier: false });
    expect(own).toBeTruthy();
    const r = await enqueueAuto(admin, new Date(), [A.ws, B.ws]);
    expect(r.queued).toBe(2);
    const auto = (await jobs(A.ws)).filter((j) => j.trigger === "auto");
    expect(auto.map((j) => `${j.source}:${j.format}`).sort()).toEqual(["competitor:carousel", "own:reels"]);
    expect((await enqueueAuto(admin, new Date(), [A.ws, B.ws])).queued).toBe(0);

    await admin.from("usage_monthly").upsert({ workspace_id: B.ws, month, analyses: 32 }, { onConflict: "workspace_id,month" });
    await addCompetitorPost(admin, B.ws, sc("b80"), "VIDEO", { is_outlier: true });
    expect((await enqueueAuto(admin, new Date(), [B.ws])).queued).toBe(0);
    expect((await jobs(B.ws)).filter((j) => j.trigger === "auto")).toHaveLength(0);
  }, 60_000);

  it("kilit: iki eşzamanlı claim aynı işi almaz; bayat running yeniden alınır", async () => {
    const ws = B.ws;
    await admin.from("analysis_jobs").delete().eq("workspace_id", ws);
    const p = await addCompetitorPost(admin, ws, sc("clm"));
    await admin.from("analysis_jobs").insert({ workspace_id: ws, source: "competitor", competitor_post_id: p, shortcode: code("clm"), format: "reels", trigger: "manual" });
    // diğer workspace'lerdeki kuyruk işi de olabilir: yalnız bu işin kazananını say
    const got = await Promise.all([claimNext(admin, new Date(), [ws]), claimNext(admin, new Date(), [ws]), claimNext(admin, new Date(), [ws])]);
    const mine = got.filter((g) => g?.workspace_id === ws);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.attempts).toBe(1);
    // TTL 15 dk: 10 dk sonra kilit hâlâ geçerli (çift işçi yok), 20 dk sonra bayat.
    expect(await claimNext(admin, new Date(Date.now() + 10 * 60_000), [ws])).toBeNull();
    const later = new Date(Date.now() + 20 * 60_000);
    const again = await claimNext(admin, later, [ws]);
    expect(again?.id).toBe(mine[0]!.id);
    expect(again?.attempts).toBe(2);
    await admin.from("analysis_jobs").delete().eq("workspace_id", ws);
  }, 60_000);

  it("heartbeat: kilit bizdeyken tazelenir; başka işçi alınca bir daha true olmaz", async () => {
    const ws = B.ws;
    await admin.from("analysis_jobs").delete().eq("workspace_id", ws);
    const p = await addCompetitorPost(admin, ws, sc("hb"));
    await admin.from("analysis_jobs").insert({ workspace_id: ws, source: "competitor", competitor_post_id: p, shortcode: code("hb"), format: "reels", trigger: "manual" });
    const job = (await claimNext(admin, new Date(), [ws]))!;
    const hb = makeHeartbeat(admin, job.id, job.locked_at);
    expect(await hb.beat()).toBe(true);
    expect(await hb.beat()).toBe(true);
    await admin.from("analysis_jobs").update({ locked_at: new Date(Date.now() + 1000).toISOString() }).eq("id", job.id); // başka işçi aldı
    expect(await hb.beat()).toBe(false);
    expect(hb.lost).toBe(true);
    expect(await hb.beat()).toBe(false);
    await admin.from("analysis_jobs").delete().eq("workspace_id", ws);
  }, 60_000);

  it("--once: kuyruğu boşaltır; bozuk iş turu düşürmez; runs.kind=post_analysis yazılır", async () => {
    const ws = A.ws;
    await admin.from("analysis_jobs").delete().eq("workspace_id", ws);
    await admin.from("usage_monthly").upsert({ workspace_id: ws, month, analyses: 0, apify_usd: 0, llm_usd: 0 }, { onConflict: "workspace_id,month" });
    const good = await addCompetitorPost(admin, ws, sc("g1"));
    const car = await addCompetitorPost(admin, ws, sc("g2"), "CAROUSEL_ALBUM");
    const bad = await addCompetitorPost(admin, ws, sc("bad"), "VIDEO");
    for (const [id, s, f] of [[good, "g1", "reels"], [car, "g2", "carousel"], [bad, "bad", "reels"]] as const) {
      await admin.from("analysis_jobs").insert({ workspace_id: ws, source: "competitor", competitor_post_id: id, shortcode: code(s), format: f, trigger: "manual" });
    }
    await admin.from("competitor_posts").update({ media_type: "IMAGE" }).eq("id", bad); // desteklenmeyen: iş başarısız olmalı, tur sürmeli
    const stats = await runWorker(admin, { once: true, sweep: false, only: [ws] });
    expect(stats).toMatchObject({ done: 2, failed: 1 });
    const list = await jobs(ws);
    expect(list.every((j) => j.status !== "queued" && j.status !== "running")).toBe(true);
    expect(list.find((j) => j.shortcode === code("bad"))!.status).toBe("failed");
    expect(list.filter((j) => j.status === "done")).toHaveLength(2);
    const { data: runs } = await admin.from("runs").select("kind, status").eq("workspace_id", ws).eq("kind", "post_analysis");
    expect(runs).toHaveLength(3);
    expect(runs!.filter((r) => r.status === "ok")).toHaveLength(2);
    expect((await runWorker(admin, { once: true, sweep: false, only: [ws] })).processed).toBe(0);
  }, 180_000);

  it("sürekli kip: signal ile durur", async () => {
    const ctl = new AbortController();
    const sleep = vi.fn(async () => ctl.abort());
    const s = await runWorker(admin, { signal: ctl.signal, sleep, sweep: false, only: [B.ws] });
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(s.processed).toBeGreaterThanOrEqual(0);
  }, 60_000);
});

function code(s: string) {
  return `WK${s}${stamp}`;
}
