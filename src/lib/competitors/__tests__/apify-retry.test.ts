import { afterEach, describe, expect, it, vi } from "vitest";
import { apifyMedia } from "@/lib/analysis/media/apify";
import { apifyFetcher, apifyProfiles, postActor } from "../apify";
import { apifyDiscovery } from "../apify-search";

// B1 (güvenlik incelemesi, 7 Ara): 408/429 yeniden denemesi ücretli ikinci koşudur. Kanca (beforeRetry) yoksa tekrar YOK;
// kanca varsa tekrar öncesi çağrılır, false dönerse (ayırma reddi) tekrar yok.
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const status = (s: number) => vi.fn().mockImplementation(async () => new Response("{}", { status: s }));

describe("Apify ücretli tekrar kuralı", () => {
  it("kancasız çağrı 429/408'de tekrar denemez (postActor, tekil, toplu, arama, hashtag, medya)", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    for (const code of [429, 408]) {
      const f = status(code);
      vi.stubGlobal("fetch", f);
      await expect(postActor("https://api.apify.com/x", {}, "tok")).rejects.toMatchObject({ code: code === 429 ? "rate_limited" : "timeout" });
      await expect(apifyFetcher.fetchCompetitor("a")).rejects.toBeTruthy();
      await expect(apifyProfiles.fetchProfiles(["a"])).rejects.toBeTruthy();
      await expect(apifyDiscovery.searchUsers("a")).rejects.toBeTruthy();
      await expect(apifyDiscovery.hashtagAuthors("a")).rejects.toBeTruthy();
      expect(await apifyMedia.fetchMedia({ shortcode: "abc", bicim: "reels" }, "/tmp")).toMatchObject({ durum: "kismi", reason: "actor_failed" });
      expect(f).toHaveBeenCalledTimes(6); // her çağrı tek istek
    }
  });

  it("kancalı çağrı tekrar öncesi ayırır; ayırma reddedilirse tekrar yok", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const order: string[] = [];
    const f = vi.fn().mockImplementation(async () => (order.push("send"), new Response("{}", { status: 429 })));
    vi.stubGlobal("fetch", f);
    const allow = vi.fn(async () => (order.push("hold"), true));
    await expect(postActor("https://api.apify.com/x", {}, "tok", allow)).rejects.toMatchObject({ code: "rate_limited" });
    expect(order).toEqual(["send", "hold", "send"]);

    order.length = 0;
    const deny = vi.fn(async () => (order.push("hold"), false));
    await expect(postActor("https://api.apify.com/x", {}, "tok", deny)).rejects.toMatchObject({ code: "rate_limited" });
    expect(order).toEqual(["send", "hold"]);

    // Kanca kaynaklardan geçer: arama/hashtag/medya
    f.mockClear();
    await expect(apifyDiscovery.searchUsers("a", { beforeRetry: deny })).rejects.toBeTruthy();
    await expect(apifyDiscovery.hashtagAuthors("a", { beforeRetry: allow })).rejects.toBeTruthy();
    await apifyMedia.fetchMedia({ shortcode: "abc", bicim: "reels" }, "/tmp", { beforeRetry: allow });
    expect(f).toHaveBeenCalledTimes(1 + 2 + 2);

    // Başarılı yanıtta kanca çağrılmaz
    const ok = vi.fn().mockResolvedValue(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", ok);
    const spy = vi.fn(async () => true);
    expect(await apifyDiscovery.searchUsers("a", { beforeRetry: spy })).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});
