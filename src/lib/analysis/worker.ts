import type { SupabaseClient } from "@supabase/supabase-js";
import { JOB_MAX_ATTEMPTS } from "./config";
import { enqueueAuto } from "./enqueue";
import { analyzePost, type AnalyzeResult, type Deps } from "./pipeline";
import type { Trigger } from "./quota";
import type { AnalysisSource } from "./types";

export type WorkerStats = { processed: number; done: number; partial: number; failed: number; skipped: number; swept: number };
export type WorkerOpts = { once?: boolean; heartbeatMs?: number; sweep?: boolean; only?: string[]; signal?: AbortSignal; pollMs?: number; sweepEveryMs?: number; deps?: Deps; now?: () => Date; sleep?: (ms: number) => Promise<void> };

type Job = { id: string; workspace_id: string; source: AnalysisSource; competitor_post_id: string | null; content_item_id: string | null; trigger: Trigger; attempts: number; locked_at: string };
// Analiz kilidi: ffmpeg + iki ağ çağrısı bir dakikayı aşabilir; kilit her adımda ve zamanlayıcıyla tazelenir (heartbeat).
// run-lock.ts'in 5 dk TTL'i rakip/bağlantı çekimleri içindir ve değişmez.
export const ANALYSIS_LOCK_TTL_MS = 15 * 60_000;
export const HEARTBEAT_EVERY_MS = 60_000;
const COLS = "id, workspace_id, source, competitor_post_id, content_item_id, trigger, attempts, locked_at";

// Tek UPDATE ile kilit (run-lock.ts deseni): sıradaki iş queued ya da kilidi bayat (süreç çökmüş) running olmalı; kazanan tek işçi.
export async function claimNext(admin: SupabaseClient, now: Date, only?: string[]): Promise<Job | null> {
  const stale = new Date(now.getTime() - ANALYSIS_LOCK_TTL_MS).toISOString();
  const cond = `status.eq.queued,and(status.eq.running,locked_at.lt.${stale})`;
  let q = admin.from("analysis_jobs").select("id, attempts").or(cond);
  if (only) q = q.in("workspace_id", only); // yalnız bu workspace'ler (test / elle çalıştırma)
  const { data: cands } = await q.order("created_at").limit(5);
  for (const c of (cands ?? []) as { id: string; attempts: number }[]) {
    if (c.attempts >= JOB_MAX_ATTEMPTS) {
      await admin.from("analysis_jobs").update({ status: "failed", error: "attempts", locked_at: null, finished_at: now.toISOString() }).eq("id", c.id);
      continue;
    }
    const { data } = await admin.from("analysis_jobs").update({ status: "running", locked_at: now.toISOString(), attempts: c.attempts + 1 }).eq("id", c.id).or(cond).select(COLS);
    if (data && data.length > 0) return data[0] as Job;
  }
  return null;
}

// Kilit tazeleme: yalnız locked_at hâlâ BENİM değerimse güncellenir (başka işçi aldıysa 0 satır → false, bir daha true olmaz).
export function makeHeartbeat(admin: SupabaseClient, jobId: string, lockedAt: string) {
  let mine = lockedAt;
  let lost = false;
  return {
    get lost() {
      return lost;
    },
    async beat(): Promise<boolean> {
      if (lost) return false;
      const next = new Date().toISOString();
      const { data } = await admin.from("analysis_jobs").update({ locked_at: next }).eq("id", jobId).eq("status", "running").eq("locked_at", mine).select("id");
      if (data && data.length > 0) {
        mine = next;
        return true;
      }
      lost = true;
      return false;
    },
  };
}

async function logRun(admin: SupabaseClient, job: Job, started: Date, status: "ok" | "error", summary: string | null, error: string | null) {
  await admin.from("runs").insert({ workspace_id: job.workspace_id, kind: "post_analysis", target_id: job.id, started_at: started.toISOString(), finished_at: new Date().toISOString(), duration_ms: Date.now() - started.getTime(), status, summary, error });
}

async function processJob(admin: SupabaseClient, job: Job, opts: WorkerOpts, now: Date): Promise<AnalyzeResult | null> {
  const started = new Date();
  const hb = makeHeartbeat(admin, job.id, job.locked_at);
  const timer = setInterval(() => void hb.beat().catch(() => null), opts.heartbeatMs ?? HEARTBEAT_EVERY_MS);
  try {
    const r = await analyzePost(admin, { source: job.source, postId: (job.source === "competitor" ? job.competitor_post_id : job.content_item_id) ?? "", workspaceId: job.workspace_id, trigger: job.trigger, jobId: job.id }, { ...opts.deps, now, heartbeat: () => hb.beat() });
    if (r.error === "lock_lost") return r; // iş başka işçide: bu süreç iş/runs yazmaz
    await logRun(admin, job, started, r.status === "failed" ? "error" : "ok", r.status, r.error ?? null).catch(() => null);
    return r;
  } catch {
    // analyzePost yalnız ayırmadan ÖNCE (DB okuma/yazma) fırlatır: güvenle yeniden denenebilir. Kilit bizde değilse dokunma.
    if (!hb.lost) {
      const last = job.attempts >= JOB_MAX_ATTEMPTS;
      await admin.from("analysis_jobs").update(last ? { status: "failed", error: "internal", locked_at: null, finished_at: new Date().toISOString() } : { status: "queued", locked_at: null }).eq("id", job.id);
      await logRun(admin, job, started, "error", null, "internal").catch(() => null);
    }
    return null;
  } finally {
    clearInterval(timer);
  }
}

// Kuyruğu işler. once: süpürme + kuyruk boşalana dek; değilse signal ile durana kadar yoklar.
export async function runWorker(admin: SupabaseClient, opts: WorkerOpts = {}): Promise<WorkerStats> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const stats: WorkerStats = { processed: 0, done: 0, partial: 0, failed: 0, skipped: 0, swept: 0 };
  let lastSweep = -Infinity;
  for (;;) {
    if (opts.sweep !== false && Date.now() - lastSweep >= (opts.sweepEveryMs ?? 15 * 60_000)) {
      lastSweep = Date.now();
      try {
        stats.swept += (await enqueueAuto(admin, now(), opts.only)).queued;
      } catch {
        // süpürme hatası kuyruğu durdurmaz
      }
    }
    let job: Job | null = null;
    while (!opts.signal?.aborted && (job = await claimNext(admin, now(), opts.only))) {
      const r = await processJob(admin, job, opts, now());
      stats.processed++;
      if (!r) stats.failed++;
      else if (r.status === "done") stats.done++;
      else if (r.status === "partial") stats.partial++;
      else if (r.status === "skipped_quota") stats.skipped++;
      else stats.failed++;
    }
    if (opts.once || opts.signal?.aborted) return stats;
    await sleep(opts.pollMs ?? 5_000);
  }
}
