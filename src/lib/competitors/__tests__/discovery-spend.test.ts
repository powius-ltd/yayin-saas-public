import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { usage, USAGE_CAP_USD } from "@/lib/billing/usage";
import { HASHTAG_LIMIT, SEARCH_LIMIT } from "../apify-search";
import { runDiscovery, seedUsd } from "../discovery";
import { CompetitorFetchError, type DiscoverySource, type FetchHooks } from "../types";

// Y2/O1 (bütçe güvenlik incelemesi, 7 Ara): tohum (arama/hashtag) çağrısı ÖNCE global sigortadan limit × birim ayırır,
// çağrı çıktıysa sonuçtan bağımsız harcanmış sayılır; iade yalnız istek çıkmadıysa.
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
type Mode = "empty" | "timeout" | "not_sent";
const source = (mode: Mode, log: string[]): DiscoverySource => {
  const go = async (kind: string): Promise<string[]> => {
    log.push(kind);
    if (mode === "timeout") throw new CompetitorFetchError("timeout", "Apify request timed out");
    if (mode === "not_sent") throw new CompetitorFetchError("failed", "Apify token is not configured", true);
    return [];
  };
  return { searchUsers: () => go("search"), hashtagAuthors: () => go("hashtag") };
};

(env ? describe : describe.skip)("keşif tohum harcaması (yerel DB, fixture demo.koc)", () => {
  let admin: SupabaseClient;
  const wsIds: string[] = [];
  const newWs = async () => {
    const { data, error } = await admin.from("workspaces").insert({ name: "disc-spend" }).select("id").single();
    if (error) throw error;
    wsIds.push(data.id);
    const p = await admin.from("business_profiles").insert({ workspace_id: data.id, ig_username: "demo.koc", keywords: ["beslenme", "koçluk", "sağlıklı"], language: "tr" });
    if (p.error) throw p.error;
    return data.id as string;
  };
  const spent = async (mode: Mode) => {
    const ws = await newWs();
    const log: string[] = [];
    expect(await runDiscovery(admin, ws, { source: source(mode, log) })).toMatchObject({ ok: true });
    return { total: (await usage.state(admin, ws)).totalUsd, log };
  };

  beforeAll(() => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    for (const id of wsIds) await admin.from("workspaces").delete().eq("id", id);
  });

  it("O1: boş sonuç ve zaman aşımı da limit × birimle harcanmış sayılır; istek çıkmadıysa tam iade", async () => {
    await spent("empty"); // önbellek ısınsın: sonraki koşularda profil kalemleri aynı
    const empty = await spent("empty");
    const timeout = await spent("timeout");
    const notSent = await spent("not_sent");
    const h = empty.log.filter((k) => k === "hashtag").length;
    const s = empty.log.filter((k) => k === "search").length;
    expect(h).toBeGreaterThan(0);
    expect(s).toBeGreaterThan(0);
    const seeds = h * seedUsd(HASHTAG_LIMIT) + s * seedUsd(SEARCH_LIMIT);
    expect(timeout.total).toBeCloseTo(empty.total, 6); // ücretlenen zaman aşımı 0 yazılmaz
    expect(empty.total - notSent.total).toBeCloseTo(seeds, 6); // sonuç sayısından bağımsız: istenen limit
  });

  it("Y2: her tohumdan ÖNCE global sigorta ayrılır; sigorta reddederse tohum çağrılmaz, keşif yine biter", async () => {
    const calls: { kind: string; usd: number }[] = [];
    const orig = usage.globalReserve.bind(usage);
    const seedAmounts = new Set([seedUsd(HASHTAG_LIMIT), seedUsd(SEARCH_LIMIT)]);
    vi.spyOn(usage, "globalReserve").mockImplementation(async (a, usd, ...rest) => {
      if (seedAmounts.has(usd)) {
        calls.push({ kind: "reserve", usd });
        return false;
      }
      return orig(a, usd, ...rest);
    });
    const ws = await newWs();
    const log: string[] = [];
    expect(await runDiscovery(admin, ws, { source: source("empty", log) })).toMatchObject({ ok: true });
    expect(log).toEqual([]);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("B1: tohumun 408/429 tekrarı öncesi global + workspace payı ayrılır; workspace reddederse tekrar yok, global geri", async () => {
    const seedAmounts = new Set([seedUsd(HASHTAG_LIMIT), seedUsd(SEARCH_LIMIT)]);
    // Kaynak: her tohumda bir kez 429 olmuş gibi kancayı çağırır; izin gelirse ikinci (ücretli) koşu sayılır.
    const retrying = (sent: string[]): DiscoverySource => {
      const go = async (kind: string, h?: FetchHooks) => {
        sent.push(kind);
        if (h?.beforeRetry && (await h.beforeRetry())) sent.push(`${kind}:retry`);
        return [];
      };
      return { searchUsers: (_t, h) => go("search", h), hashtagAuthors: (_t, h) => go("hashtag", h) };
    };
    await spent("empty"); // önbellek ısınsın
    const base = await spent("empty");
    const ws = await newWs();
    const sent: string[] = [];
    expect(await runDiscovery(admin, ws, { source: retrying(sent) })).toMatchObject({ ok: true });
    const h = sent.filter((k) => k === "hashtag:retry").length;
    const s = sent.filter((k) => k === "search:retry").length;
    expect(h).toBeGreaterThan(0);
    expect(s).toBeGreaterThan(0);
    const extra = h * seedUsd(HASHTAG_LIMIT) + s * seedUsd(SEARCH_LIMIT);
    expect((await usage.state(admin, ws)).totalUsd - base.total).toBeCloseTo(extra, 6); // tekrar kendi payıyla deftere

    // Workspace payı reddedilir: tekrar yok, global ayırma geri alınır.
    const global: number[] = [];
    const origG = usage.globalReserve.bind(usage);
    const origAdd = usage.globalAdd.bind(usage);
    const origR = usage.reserve.bind(usage);
    vi.spyOn(usage, "globalReserve").mockImplementation(async (a, usd, ...rest) => (seedAmounts.has(usd) && global.push(usd), origG(a, usd, ...rest)));
    vi.spyOn(usage, "globalAdd").mockImplementation(async (a, usd, ...rest) => (seedAmounts.has(-usd) && global.push(usd), origAdd(a, usd, ...rest)));
    vi.spyOn(usage, "reserve").mockImplementation(async (a, w, amt, ...rest) => (seedAmounts.has(amt.apifyUsd ?? -1) ? false : origR(a, w, amt, ...rest)));
    const ws2 = await newWs();
    const sent2: string[] = [];
    expect(await runDiscovery(admin, ws2, { source: retrying(sent2) })).toMatchObject({ ok: true });
    expect(sent2.some((k) => k.endsWith(":retry"))).toBe(false);
    expect((await usage.state(admin, ws2)).totalUsd).toBeCloseTo(base.total, 6);
    const tries = sent2.length; // her tohum: ilk ayırma (kalır) + tekrar ayırması + iadesi
    expect(global.length).toBe(tries * 3);
    expect(global.reduce((a, b) => a + b, 0)).toBeCloseTo(sent2.reduce((a, k) => a + seedUsd(k === "hashtag" ? HASHTAG_LIMIT : SEARCH_LIMIT), 0), 9);
  });

  it("B3: keşifteki profil çekimleri kullanıcı tavanına (guard, 1,5 $) bakar, sert tavana (3×) değil", async () => {
    await admin.from("ig_accounts").delete().eq("username", "demo.koc"); // önbellek ıskası: ücretli ayırma yolu çalışsın
    const caps: unknown[] = [];
    const origR = usage.reserve.bind(usage);
    vi.spyOn(usage, "reserve").mockImplementation(async (a, w, amt, now, cap) => (now !== undefined && cap !== undefined && caps.push(cap), origR(a, w, amt, now, cap)));
    const ws = await newWs();
    expect(await runDiscovery(admin, ws, { source: source("empty", []) })).toMatchObject({ ok: true });
    expect(caps.length).toBeGreaterThan(0);
    expect(caps.every((c) => c === USAGE_CAP_USD)).toBe(true);
  });

  it("Y2: global sigorta ayrımı çağrıdan önce, istek çıkmadıysa globalAdd ile geri", async () => {
    const order: string[] = [];
    const seedAmounts = new Set([seedUsd(HASHTAG_LIMIT), seedUsd(SEARCH_LIMIT)]);
    const orig = usage.globalReserve.bind(usage);
    const origAdd = usage.globalAdd.bind(usage);
    vi.spyOn(usage, "globalReserve").mockImplementation(async (a, usd, ...rest) => (seedAmounts.has(usd) && order.push("reserve"), orig(a, usd, ...rest)));
    vi.spyOn(usage, "globalAdd").mockImplementation(async (a, usd, ...rest) => (seedAmounts.has(-usd) && order.push("refund"), origAdd(a, usd, ...rest)));
    const ws = await newWs();
    const log: string[] = [];
    const src = source("not_sent", log);
    const wrapped: DiscoverySource = {
      searchUsers: (t) => (order.push("call"), src.searchUsers(t)),
      hashtagAuthors: (t) => (order.push("call"), src.hashtagAuthors(t)),
    };
    expect(await runDiscovery(admin, ws, { source: wrapped })).toMatchObject({ ok: true });
    expect(order.length).toBeGreaterThan(0);
    for (let i = 0; i < order.length; i += 3) expect(order.slice(i, i + 3)).toEqual(["reserve", "call", "refund"]);
  });
});
