import { afterEach, describe, expect, it, vi } from "vitest";
import { apifyFetcher, apifyProfiles, apifyRequest } from "../apify";
import { apifyFixtureDiscovery, apifyFixtureFetcher, apifyFixtureProfiles } from "../apify-fixture";
import { mapApifyAccount, mapApifyBatch, mapApifyResult, viewCountOf } from "../apify-map";
import { apifyDiscovery, hashtagRequest, searchRequest } from "../apify-search";
import { scorePosts } from "../outlier";
import { getFetcher } from "../source";
import atolyenova from "../fixtures/apify/atolyenova.json";
import kisisel from "../fixtures/apify/kisisel.deniz.json";
import demoKoc from "../fixtures/apify/demo.koc.json";
import mutfak from "../fixtures/apify/mutfakdefteri.json";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Apify eşlemesi", () => {
  it("profil ve gönderi alanlarını eşler", () => {
    const { profile, posts } = mapApifyResult([atolyenova], "atolyenova");
    expect(profile).toEqual({ username: "atolyenova", displayName: "Atölye Nova", followersCount: 18420, mediaCount: 487 });
    expect(posts).toHaveLength(12);
    expect(new Set(posts.map((p) => p.externalId)).size).toBe(12);
    const types = new Set(posts.map((p) => p.mediaType));
    expect([...types].every((t) => ["IMAGE", "VIDEO", "CAROUSEL_ALBUM"].includes(t))).toBe(true);
    expect(posts[0].permalink).toMatch(/^https:\/\/www\.instagram\.com\//);
  });
  it("gizli beğeni (-1) 0 olur", () => {
    const { posts } = mapApifyResult([atolyenova], "atolyenova");
    expect(atolyenova.latestPosts[4].likesCount).toBe(-1);
    expect(posts[4].likeCount).toBe(0);
  });
  it("izlenme: videoPlayCount önce, yoksa videoViewCount, video değilse null", () => {
    expect(viewCountOf({ type: "Video", videoPlayCount: 900, videoViewCount: 500 })).toBe(900);
    expect(viewCountOf({ type: "Video", videoViewCount: 500 })).toBe(500);
    expect(viewCountOf({ type: "Video" })).toBeNull();
    expect(viewCountOf({ type: "Image", videoViewCount: 500 })).toBeNull();
    const { posts } = mapApifyResult([mutfak], "mutfakdefteri");
    const raw = mutfak.latestPosts.find((p) => p.type === "Video")!;
    expect(posts.find((p) => p.externalId === raw.id)!.viewCount).toBe(raw.videoPlayCount);
  });
  it("kişisel hesap hata değil, veri döner", () => {
    expect(kisisel.isBusinessAccount).toBe(false);
    const { posts } = mapApifyResult([kisisel], "kisisel.deniz");
    expect(posts.length).toBe(12);
    // playCount yok: videoViewCount'a düşer.
    const v = posts.find((p) => p.mediaType === "VIDEO");
    expect(v?.viewCount).not.toBeNull();
  });
  it("boş dizi, hata öğesi ve gizli hesap not_public", () => {
    for (const bad of [[], [{ error: "not_found" }], [{ ...atolyenova, private: true }], null, undefined])
      expect(() => mapApifyResult(bad, "x")).toThrowError(expect.objectContaining({ code: "not_public" }));
  });
  it("kimliği ya da tarihi olmayan gönderiyi atlar, açıklamayı 200'e kısaltır", () => {
    const { posts } = mapApifyResult(
      [{ username: "a", latestPosts: [{ id: "1" }, { id: "2", url: "u", timestamp: "2026-11-01T00:00:00Z", caption: "x".repeat(500), type: "Sidecar" }] }],
      "a",
    );
    expect(posts).toHaveLength(1);
    expect(posts[0].caption).toHaveLength(200);
    expect(posts[0].mediaType).toBe("CAROUSEL_ALBUM");
  });
  it("eşlenen gönderilerde öne çıkan çıkar", () => {
    expect(scorePosts(mapApifyResult([atolyenova], "atolyenova").posts).some((p) => p.isOutlier)).toBe(true);
  });
});

describe("apify-fixture çekici", () => {
  it("kayıtlı hesaplar ve türetilmiş ad çalışır, aynı ad aynı veri", async () => {
    for (const u of ["atolyenova", "mutfakdefteri", "kisisel.deniz", "yeni.hesap"]) {
      const r = await apifyFixtureFetcher.fetchCompetitor(u);
      expect(r.posts).toHaveLength(12);
      expect(r).toEqual(await apifyFixtureFetcher.fetchCompetitor(u));
    }
    const a = await apifyFixtureFetcher.fetchCompetitor("yeni.hesap");
    expect(a.profile.username).toBe("yeni.hesap");
    expect(a.posts[0].externalId).not.toBe((await apifyFixtureFetcher.fetchCompetitor("baska.hesap")).posts[0].externalId);
  });
  it("gizli/bulunamayan hesap not_public", async () => {
    await expect(apifyFixtureFetcher.fetchCompetitor("gizli.hesap")).rejects.toMatchObject({ code: "not_public" });
    await expect(apifyFixtureFetcher.fetchCompetitor("yok_biri")).rejects.toMatchObject({ code: "not_public" });
  });
});

describe("apify çekici (sahte fetch)", () => {
  it("doğru adres, girdi ve başlıkla çağırır", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([atolyenova]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await apifyFetcher.fetchCompetitor("atolyenova");
    expect(r.posts).toHaveLength(12);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.apify.com/v2/acts/apify~instagram-profile-scraper/run-sync-get-dataset-items?timeout=120");
    expect(JSON.parse(init.body)).toEqual({ usernames: ["atolyenova"], resultsLimit: 12 });
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(apifyRequest("x").body.usernames).toEqual(["x"]);
  });
  it("token yoksa failed", async () => {
    vi.stubEnv("APIFY_TOKEN", "");
    await expect(apifyFetcher.fetchCompetitor("a")).rejects.toMatchObject({ code: "failed" });
  });
  it("408/429: kancasız tekrar yok (ücretli ikinci koşu ayırmasız çıkmaz), hata kodu döner", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const f = vi.fn().mockImplementation(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", f);
    await expect(apifyFetcher.fetchCompetitor("a")).rejects.toMatchObject({ code: "rate_limited" });
    expect(f).toHaveBeenCalledTimes(1);
    const g = vi.fn().mockImplementation(async () => new Response("{}", { status: 408 }));
    vi.stubGlobal("fetch", g);
    await expect(apifyFetcher.fetchCompetitor("a")).rejects.toMatchObject({ code: "timeout" });
  });
  it("boş sonuç not_public, 500 failed", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("[]", { status: 200 })));
    await expect(apifyFetcher.fetchCompetitor("a")).rejects.toMatchObject({ code: "not_public" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x", { status: 500 })));
    await expect(apifyFetcher.fetchCompetitor("a")).rejects.toMatchObject({ code: "failed" });
  });
});

describe("kaynak seçimi", () => {
  it("varsayılan apify-fixture, diğerleri adıyla", () => {
    vi.stubEnv("COMPETITOR_SOURCE", "");
    const def = getFetcher();
    expect(def).toBe(apifyFixtureFetcher);
    vi.stubEnv("COMPETITOR_SOURCE", "apify");
    expect(getFetcher()).toBe(apifyFetcher);
    vi.stubEnv("COMPETITOR_SOURCE", "bilinmeyen");
    expect(getFetcher()).toBe(def);
  });
});

describe("v2 eşleme: related, bio, follows, hashtags, format, likesHidden", () => {
  it("alanları eşler", () => {
    const a = mapApifyAccount(demoKoc as never, "demo.koc");
    expect(a).toMatchObject({ username: "demo.koc", followers: 3200, follows: 410, postsCount: 96, isPrivate: false, language: "tr" });
    expect(a.bio).toContain("beslenme");
    expect(a.related).toHaveLength(12);
    expect(a.topHashtags.length).toBeGreaterThan(0);
    expect(a.posts).toHaveLength(12);
    const types = new Set(a.posts.map((p) => p.format));
    expect(types).toEqual(new Set(["reels", "carousel", "image"]));
    expect(a.posts.filter((p) => p.format === "reels").every((p) => p.views != null)).toBe(true);
    expect(a.posts.filter((p) => p.format !== "reels").every((p) => p.views == null)).toBe(true);
    expect(a.lastPostAt).toBe(a.posts.map((p) => p.postedAt).sort().pop());
  });
  it("gizli beğeni: likes null + likesHidden; eski alan 0 kalır", () => {
    const a = mapApifyAccount(atolyenova as never, "atolyenova");
    expect(a.posts[4]).toMatchObject({ likes: null, likesHidden: true });
    expect(a.posts[0]).toMatchObject({ likes: 261, likesHidden: false });
    expect(mapApifyResult([atolyenova], "atolyenova").posts[4].likeCount).toBe(0);
  });
  it("açıklamadan hashtag çıkarır, gizli hesapta gönderi yok", () => {
    const a = mapApifyAccount({ username: "x", latestPosts: [{ id: "1", url: "u", timestamp: "2026-11-01T00:00:00Z", caption: "Selam #Seramik #atölye", likesCount: 3 }] }, "x");
    expect(a.posts[0].hashtags).toEqual(["seramik", "atölye"]);
    expect(mapApifyAccount({ username: "x", private: true, latestPosts: [{ id: "1", url: "u", timestamp: "2026-11-01T00:00:00Z" }] }, "x")).toMatchObject({ isPrivate: true, posts: [], lastPostAt: null });
  });
  it("toplu: hata öğesi ve yanıtta olmayan ad missing", () => {
    const b = mapApifyBatch([atolyenova, { error: "x", username: "b" }], ["atolyenova", "b", "c"]);
    expect(Object.keys(b.accounts)).toEqual(["atolyenova"]);
    expect(b.missing).toEqual(["b", "c"]);
  });
});

describe("v2 fixture profil kaynağı", () => {
  it("demo.koc: 12 related, ≥3 hedef bandı (ratio>5), 1 sahte örüntülü hesap", async () => {
    const demo = (await apifyFixtureProfiles.fetchProfiles(["demo.koc"])).accounts["demo.koc"];
    const rel = await apifyFixtureProfiles.fetchProfiles(demo.related);
    expect(demo.related).toHaveLength(12);
    const target = Object.values(rel.accounts).filter((a) => a.followers / demo.followers > 5);
    expect(target.length).toBeGreaterThanOrEqual(3);
    const sisik = rel.accounts["sisik.hesap"];
    expect(sisik.bio).toBe("");
    expect(sisik.posts.every((p) => (p.likes ?? 0) <= 8 && p.comments === 0)).toBe(true);
    expect(rel.missing).toEqual(["yok_hesap"]);
  });
  it("tek toplu çağrı, deterministik; gönderi tarihleri bugüne kaydırılır (en yeni ≤ 3 gün)", async () => {
    const a = await apifyFixtureProfiles.fetchProfiles(["demo.koc", "atolyenova", "koc.ayse"]);
    expect(a).toEqual(await apifyFixtureProfiles.fetchProfiles(["demo.koc", "atolyenova", "koc.ayse"]));
    for (const acc of Object.values(a.accounts)) {
      expect(Date.now() - new Date(acc.lastPostAt as string).getTime()).toBeLessThan(15 * 86_400_000);
    }
    expect(a.accounts["koc.ayse"].followers).toBe(4200);
  });
  it("arama ve hashtag fixture'ı; bilinmeyen terim boş", async () => {
    expect(await apifyFixtureDiscovery.searchUsers("Koçluk")).toContain("koc.ayse");
    expect(await apifyFixtureDiscovery.searchUsers("sağlıklı")).toContain("fit.rutin");
    expect(await apifyFixtureDiscovery.hashtagAuthors("#beslenme")).toContain("fit.rutin");
    expect(await apifyFixtureDiscovery.hashtagAuthors("yokboyle")).toEqual([]);
  });
});

describe("v2 gerçek Apify kodu (sahte fetch)", () => {
  it("toplu profil: tek istek, usernames dizisi, doğru adres", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify([atolyenova, mutfak]), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const r = await apifyProfiles.fetchProfiles(["atolyenova", "mutfakdefteri", "yok.biri"]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe("https://api.apify.com/v2/acts/apify~instagram-profile-scraper/run-sync-get-dataset-items?timeout=120");
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ usernames: ["atolyenova", "mutfakdefteri", "yok.biri"], resultsLimit: 12 });
    expect(Object.keys(r.accounts)).toEqual(["atolyenova", "mutfakdefteri"]);
    expect(r.missing).toEqual(["yok.biri"]);
    f.mockClear();
    expect(await apifyProfiles.fetchProfiles([])).toEqual({ accounts: {}, missing: [] });
    expect(f).not.toHaveBeenCalled();
  });
  it("arama ve hashtag: adres, girdi, tekilleştirme; token yoksa failed", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ username: "A.b" }, { username: "a.b" }, { username: "c" }, { x: 1 }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ ownerUsername: "z1" }, { ownerUsername: "z1" }]), { status: 200 }));
    vi.stubGlobal("fetch", f);
    expect(await apifyDiscovery.searchUsers("koçluk")).toEqual(["a.b", "c"]);
    expect(f.mock.calls[0][0]).toBe("https://api.apify.com/v2/acts/apify~instagram-search-scraper/run-sync-get-dataset-items?timeout=120");
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual(searchRequest("koçluk").body);
    expect(await apifyDiscovery.hashtagAuthors("#beslenme")).toEqual(["z1"]);
    expect(f.mock.calls[1][0]).toContain("apify~instagram-hashtag-scraper");
    expect(JSON.parse(f.mock.calls[1][1].body)).toEqual(hashtagRequest("beslenme").body);
    vi.stubEnv("APIFY_TOKEN", "");
    await expect(apifyDiscovery.searchUsers("x")).rejects.toMatchObject({ code: "failed" });
  });
  it("408/429 kancayla (ayırma alınınca) bir kez yeniden denenir (toplu ve arama)", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const hooks = { beforeRetry: async () => true };
    const f = vi.fn().mockImplementation(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", f);
    await expect(apifyProfiles.fetchProfiles(["a"], hooks)).rejects.toMatchObject({ code: "rate_limited" });
    expect(f).toHaveBeenCalledTimes(2);
    f.mockClear();
    await expect(apifyDiscovery.hashtagAuthors("a", hooks)).rejects.toMatchObject({ code: "rate_limited" });
    expect(f).toHaveBeenCalledTimes(2);
    const ok = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 408 })).mockResolvedValueOnce(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", ok);
    expect(await apifyDiscovery.searchUsers("a", hooks)).toEqual([]);
  });
});
