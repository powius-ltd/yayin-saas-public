import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { apifyFixtureDiscovery } from "../apify-fixture";
import { acceptCandidatesFor, canSuggestMore, estimateDiscoveryUsd, rejectCandidateFor, runDiscovery } from "../discovery";
import { usage, USAGE_CAP_USD } from "@/lib/billing/usage";
import type { DiscoverySource } from "../types";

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
const spy = (): DiscoverySource & { calls: () => number } => {
  const s = vi.fn(apifyFixtureDiscovery.searchUsers);
  const h = vi.fn(apifyFixtureDiscovery.hashtagAuthors);
  return { searchUsers: s, hashtagAuthors: h, calls: () => s.mock.calls.length + h.mock.calls.length };
};

(env ? describe : describe.skip)("keşif servisi (yerel DB, fixture demo.koc)", () => {
  let admin: SupabaseClient;
  const wsIds: string[] = [];
  const newWs = async (withProfile = true) => {
    const { data, error } = await admin.from("workspaces").insert({ name: "disc-test" }).select("id").single();
    if (error) throw error;
    wsIds.push(data.id);
    if (withProfile) {
      const p = await admin.from("business_profiles").insert({ workspace_id: data.id, ig_username: "demo.koc", keywords: ["beslenme", "koçluk", "sağlıklı"], language: "tr" });
      if (p.error) throw p.error;
    }
    return data.id as string;
  };
  const cands = async (ws: string, status?: string) => {
    let q = admin.from("competitor_candidates").select("*").eq("workspace_id", ws);
    if (status) q = q.eq("status", status);
    return (await q).data ?? [];
  };

  beforeAll(() => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  });
  afterAll(async () => {
    for (const id of wsIds) await admin.from("workspaces").delete().eq("id", id);
  });

  it("demo.koc: 8 aday (5 benzer + 3 hedef), her birinde 2 neden, sahte hesap elenir", async () => {
    const ws = await newWs();
    const r = await runDiscovery(admin, ws);
    expect(r).toMatchObject({ ok: true, candidates: 8, batch: 1 });
    const rows = await cands(ws);
    expect(rows).toHaveLength(8);
    expect(rows.filter((c) => c.grp === "similar")).toHaveLength(5);
    expect(rows.filter((c) => c.grp === "target")).toHaveLength(3);
    expect(rows.every((c) => Array.isArray(c.reasons) && c.reasons.length === 2 && c.status === "suggested")).toBe(true);
    const names = rows.map((c) => c.username);
    expect(names).not.toContain("sisik.hesap"); // G_a < 45
    expect(names).not.toContain("demo.koc");
    expect(names).not.toContain("yok_hesap");
    const { data: run } = await admin.from("runs").select("kind, status").eq("workspace_id", ws).single();
    expect(run).toEqual({ kind: "competitor_discovery", status: "ok" });
    expect((await usage.state(admin, ws)).estimated).toBe(true); // sahte modda tahmini $ yazılır
  });

  it("reddedilen yenilemede yok; yenileme önceki bekleyenleri tekrar önermez", async () => {
    const ws = await newWs();
    await runDiscovery(admin, ws);
    const first = (await cands(ws)).map((c) => c.username as string);
    expect(await rejectCandidateFor(admin, ws, first[0])).toBe(true);
    expect(await rejectCandidateFor(admin, ws, first[0])).toBe(false); // artık bekleyen değil
    const r = await runDiscovery(admin, ws, { refresh: true });
    expect(r).toMatchObject({ ok: true, batch: 2 });
    const suggested = (await cands(ws, "suggested")).map((c) => c.username as string);
    expect(suggested).not.toContain(first[0]);
    for (const u of first) expect(suggested).not.toContain(u);
    expect((await cands(ws, "rejected")).map((c) => c.username)).toEqual([first[0]]);
  });

  it("onay: 5'e kadar, 6. 'limit'; rakip source=suggested, frequency=auto, ilk çekim yapıldı", async () => {
    const ws = await newWs();
    await runDiscovery(admin, ws);
    const names = (await cands(ws)).map((c) => c.username as string);
    expect(await acceptCandidatesFor(admin, ws, names.slice(0, 6))).toEqual({ ok: false, error: "limit" });
    expect(await acceptCandidatesFor(admin, ws, ["bilinmeyen.biri"])).toEqual({ ok: false, error: "invalid" });
    expect(await acceptCandidatesFor(admin, ws, names.slice(0, 3))).toEqual({ ok: true, added: 3 });
    const { data: comps } = await admin.from("competitors").select("username, source, frequency, status, realness").eq("workspace_id", ws);
    expect(comps).toHaveLength(3);
    expect(comps!.every((c) => c.source === "suggested" && c.frequency === "auto" && c.status === "ok" && c.realness != null)).toBe(true);
    expect((await cands(ws, "accepted")).length).toBe(3);
    expect(await acceptCandidatesFor(admin, ws, names.slice(3, 6))).toEqual({ ok: false, error: "limit" }); // 3+3 > 5
    expect(await acceptCandidatesFor(admin, ws, names.slice(3, 5))).toEqual({ ok: true, added: 2 });
  });

  it("tavan dolu: budget hatası, çağrı 0, bekleyen öneri değişmez", async () => {
    const ws = await newWs();
    await usage.charge(admin, ws, { apifyUsd: USAGE_CAP_USD, estimated: true });
    const src = spy();
    expect(await runDiscovery(admin, ws, { source: src })).toEqual({ ok: false, code: "budget" });
    expect(src.calls()).toBe(0);
    expect(await cands(ws)).toHaveLength(0);
    const { data: run } = await admin.from("runs").select("error").eq("workspace_id", ws).single();
    expect(run!.error).toBe("budget"); // yalnız kod
  });

  it("eşzamanlı 10 keşif: ayırma atomik, tavan aşılmaz", async () => {
    const ws = await newWs();
    await usage.charge(admin, ws, { apifyUsd: 1.0, estimated: true }); // kalan 0,5: tek tahmin (~0,46) sığar
    const res = await Promise.all(Array.from({ length: 10 }, () => runDiscovery(admin, ws)));
    expect(res.filter((r) => r.ok).length).toBeLessThanOrEqual(1);
    expect(res.filter((r) => !r.ok).every((r) => !r.ok && r.code === "budget")).toBe(true);
    expect((await usage.state(admin, ws)).totalUsd).toBeLessThanOrEqual(USAGE_CAP_USD + 1e-9);
  });

  it("%80 kullanımda yeni öneri kapalı; tahmini tutar tavanın altında", async () => {
    const ws = await newWs();
    await usage.charge(admin, ws, { apifyUsd: USAGE_CAP_USD * 0.85, estimated: true });
    expect(await runDiscovery(admin, ws)).toEqual({ ok: false, code: "budget" });
    expect(estimateDiscoveryUsd()).toBeLessThan(USAGE_CAP_USD);
    expect(estimateDiscoveryUsd()).toBeCloseTo(36 * 0.0026 + (3 * 30 + 3 * 20) * 0.0026); // kendi hesap + 5 izlenen + 30 profil + tohum limiti × birim
    const w2 = await newWs();
    await usage.charge(admin, w2, { llmUsd: 1.3, estimated: true }); // yalnız LLM: toplam %87
    expect(await canSuggestMore(admin, w2)).toBe(false);
    expect(await canSuggestMore(admin, await newWs())).toBe(true);
  });

  it("profil yoksa no_profile", async () => {
    const ws = await newWs(false);
    expect(await runDiscovery(admin, ws)).toEqual({ ok: false, code: "no_profile" });
  });
});
