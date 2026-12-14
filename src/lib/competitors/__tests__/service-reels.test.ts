import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { localEnv } from "@/lib/analysis/__tests__/helpers/db";
import { apifyFixtureProfiles } from "../apify-fixture";
import { getAccounts } from "../cache";
import { fixtureReels } from "../reels-fixture";
import { shortCodeOf, type ReelSource } from "../reels";
import { runCompetitorFetch, type DueCompetitor } from "../service";
import { CompetitorFetchError, type ProfileSource } from "../types";

const env = localEnv();
const NAMES = ["reels.deneme", "reels.hata", "reels.koru"];
const DAY = 86_400_000;

// Fixture Reels'in izlenmesini ayırt edilebilir değere çevirir (zenginleştirmeden geldiği görülsün).
function marked(): ReelSource & { fetchReels: ReturnType<typeof vi.fn> } {
  return {
    fetchReels: vi.fn(async (u: string, n: number) =>
      (await fixtureReels.fetchReels(u, n)).map((r) => {
        const x = r as { isPinned?: boolean; videoPlayCount?: number };
        return x.isPinned ? x : { ...x, videoPlayCount: 777_000 + (x.videoPlayCount ?? 0) };
      }),
    ),
  };
}

(env ? describe : describe.skip)("runCompetitorFetch + Reels zenginleştirme (yerel DB, fixture)", () => {
  let admin: SupabaseClient;
  let ws = "";

  async function add(username: string): Promise<DueCompetitor> {
    const { data, error } = await admin.from("competitors").insert({ workspace_id: ws, username, frequency: "weekly" }).select("id, workspace_id, username, frequency, attempts").single();
    if (error) throw error;
    return data as DueCompetitor;
  }

  beforeAll(async () => {
    admin = createClient(env!.API_URL, env!.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    await admin.from("ig_accounts").delete().in("username", NAMES);
    const { data, error } = await admin.from("workspaces").insert({ name: "reels-test" }).select("id").single();
    if (error) throw error;
    ws = data.id;
  });
  afterAll(async () => {
    await admin.from("workspaces").delete().eq("id", ws);
    await admin.from("ig_accounts").delete().in("username", NAMES);
  });

  it("ilk çekimde N=12+3, sonra N=4+3; izlenme ig_posts ve competitor_posts'a yazılır", async () => {
    const c = await add("reels.deneme");
    const src = marked();
    expect(await runCompetitorFetch(admin, c, { reelSource: src })).toMatchObject({ ok: true });
    expect(src.fetchReels).toHaveBeenCalledWith("reels.deneme", 15, expect.anything());
    const { data: cp } = await admin.from("competitor_posts").select("view_count, format").eq("competitor_id", c.id).eq("format", "reels");
    expect(cp!.length).toBeGreaterThan(0);
    expect(cp!.every((r) => r.view_count >= 777_000)).toBe(true);
    const { data: ig } = await admin.from("ig_posts").select("views").eq("username", "reels.deneme").eq("format", "reels");
    expect(ig!.every((r) => r.views >= 777_000)).toBe(true);
    const { data: run } = await admin.from("runs").select("summary").eq("target_id", c.id).single();
    expect(run!.summary).toMatch(/reels \d+$/);

    expect(await runCompetitorFetch(admin, c, { reelSource: src })).toMatchObject({ ok: true });
    expect(src.fetchReels).toHaveBeenLastCalledWith("reels.deneme", 7, expect.anything());
  });

  it("zenginleştirme başarısızsa profil ve gönderiler yine kaydedilir; runs özetinde hata kodu", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const c = await add("reels.hata");
    const bad: ReelSource = { fetchReels: async () => { throw new CompetitorFetchError("rate_limited", "x"); } };
    expect(await runCompetitorFetch(admin, c, { reelSource: bad })).toMatchObject({ ok: true, posts: 12 });
    const { data: row } = await admin.from("competitors").select("status, last_error").eq("id", c.id).single();
    expect(row).toMatchObject({ status: "ok", last_error: null });
    const { data: run } = await admin.from("runs").select("summary").eq("target_id", c.id).single();
    expect(run!.summary).toContain("reels failed: rate_limited");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("profil yenilemesi (izlenmesiz profil aktörü) zenginleştirilmiş izlenmeyi silmez", async () => {
    // Canlı profil aktörü gibi: izlenme yok.
    const noViews: ProfileSource = {
      async fetchProfiles(us) {
        const b = await apifyFixtureProfiles.fetchProfiles(us);
        for (const a of Object.values(b.accounts)) for (const p of a.posts) p.views = null;
        return b;
      },
    };
    await getAccounts(admin, ["reels.koru"], ws, { source: noViews });
    const { data: before } = await admin.from("ig_posts").select("external_id, permalink, views").eq("username", "reels.koru").eq("format", "reels");
    expect(before!.length).toBeGreaterThan(0);
    expect(before!.every((r) => r.views == null)).toBe(true);
    const target = before![0];
    expect(shortCodeOf(target.permalink)).toBeTruthy();
    await admin.from("ig_posts").update({ views: 4242 }).eq("external_id", target.external_id);

    await admin.from("ig_accounts").update({ last_fetched_at: new Date(Date.now() - 30 * DAY).toISOString() }).eq("username", "reels.koru");
    const got = await getAccounts(admin, ["reels.koru"], ws, { source: noViews });
    expect(got.fetched).toEqual(["reels.koru"]);
    const { data: after } = await admin.from("ig_posts").select("views").eq("external_id", target.external_id).single();
    expect(after!.views).toBe(4242);
  });
});
