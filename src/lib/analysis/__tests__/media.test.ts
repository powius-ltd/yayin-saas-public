import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withTmpDir } from "../ffmpeg";
import { allowedMediaUrl, download, apifyMedia, postRequest } from "../media/apify";
import { fixtureMedia } from "../media/fixture";
import { getMediaSource } from "../media/source";
import { measureLocal } from "../local";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// Magic baytlı sahte gövdeler: mp4 ("ftyp" 4. bayttan) ve JPEG (FF D8 FF).
const mp4Bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => ("ftyp".charCodeAt(i - 4) || 0) * Number(i >= 4 && i < 8));
const jpgBytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => [0xff, 0xd8, 0xff][i] ?? 0);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("fixture kaynağı", () => {
  it("ağsız (fetch 0) sentetik video üretir; ölçülebilir", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await withTmpDir(async (dir) => {
      const m = await fixtureMedia.fetchMedia({ shortcode: "bes501x", bicim: "reels" }, dir);
      expect(m.durum).toBe("tam");
      expect(m.videoPath).toBeTruthy();
      expect(m.apify.audio_id).toBe("aud_bes501");
      expect(m.fixtureHints).toBeTruthy();
      const local = await measureLocal(m.videoPath!, dir);
      expect(local.sahneler.length).toBeGreaterThanOrEqual(3);
    });
    expect(f).not.toHaveBeenCalled();
  }, 60_000);

  it("karusel: slayt görselleri; bilinmeyen shortcode varsayılan", async () => {
    await withTmpDir(async (dir) => {
      const c = await fixtureMedia.fetchMedia({ shortcode: "bes502x", bicim: "carousel" }, dir);
      expect(c.imagePaths).toHaveLength(4);
      const d = await fixtureMedia.fetchMedia({ shortcode: "bilinmeyen", bicim: "reels" }, dir);
      expect(d.videoPath).toBeTruthy();
      expect((await readdir(dir)).length).toBeGreaterThan(0);
    });
  }, 60_000);

  it("varsayılan kaynak fixture", () => {
    expect(getMediaSource()).toBe(fixtureMedia);
    vi.stubEnv("MEDIA_SOURCE", "apify");
    expect(getMediaSource()).toBe(apifyMedia);
  });
});

describe("apify kaynağı (sahte fetch)", () => {
  it("aktör adresi/girdi ve kimlik başlığı; videoUrl indirilir", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("apify.com")) return json([{ videoUrl: "https://scontent.cdninstagram.com/v.mp4", displayUrl: "https://scontent.cdninstagram.com/c.jpg", musicInfo: { audio_id: "a1", uses_original_audio: false } }]);
      return new Response(mp4Bytes(1000), { status: 200, headers: { "content-length": "1000" } });
    });
    await withTmpDir(async (dir) => {
      const r = await apifyMedia.fetchMedia({ shortcode: "SC1", bicim: "reels" }, dir, { beforeRetry: async () => true });
      expect(r.durum).toBe("tam");
      expect(r.apify).toEqual({ uses_original_audio: false, audio_id: "a1" });
      expect(r.videoPath).toBe(join(dir, "src_video.mp4"));
    });
    expect(calls[0].url).toContain("apify~instagram-post-scraper");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(postRequest("SC1").body);
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(calls[1].url).toBe("https://scontent.cdninstagram.com/v.mp4");
  });

  it("61 MB (başlıkla) kismi", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("apify.com")
        ? json([{ videoUrl: "https://scontent.cdninstagram.com/v.mp4", displayUrl: "https://scontent.cdninstagram.com/c.jpg" }])
        : new Response(new Uint8Array(10), { status: 200, headers: { "content-length": String(61 * 1024 * 1024) } }),
    );
    await withTmpDir(async (dir) => {
      const r = await apifyMedia.fetchMedia({ shortcode: "SC1", bicim: "reels" }, dir);
      expect(r).toMatchObject({ durum: "kismi", reason: "too_large", videoPath: null, coverUrl: "https://scontent.cdninstagram.com/c.jpg" });
    });
  });

  it("61 MB (başlıksız akış) kesilir", async () => {
    const big = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(8 * 1024 * 1024));
      },
    });
    vi.stubGlobal("fetch", async () => new Response(big, { status: 200 }));
    await withTmpDir(async (dir) => {
      expect(await download("https://scontent.cdninstagram.com/x", join(dir, "x"))).toEqual({ ok: false, reason: "too_large" });
    });
  });

  it("429'da bir yeniden deneme (aktör: ayırma kancasıyla; indirme: ücretsiz)", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    let actor = 0;
    let dl = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("apify.com")) return ++actor === 1 ? json({}, 429) : json([{ videoUrl: "https://scontent.cdninstagram.com/v.mp4" }]);
      return ++dl === 1 ? new Response("", { status: 429 }) : new Response(mp4Bytes(16), { status: 200 });
    });
    await withTmpDir(async (dir) => {
      const r = await apifyMedia.fetchMedia({ shortcode: "SC1", bicim: "reels" }, dir, { beforeRetry: async () => true });
      expect(r.durum).toBe("tam");
    });
    expect([actor, dl]).toEqual([2, 2]);
  });

  it("429 → kismi (kancasız tekrar yok, kancalı iki kez), anahtarsız → kismi, fetch yok", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    let n = 0;
    vi.stubGlobal("fetch", async () => (++n, json({}, 429)));
    await withTmpDir(async (dir) => {
      expect((await apifyMedia.fetchMedia({ shortcode: "SC1", bicim: "reels" }, dir)).reason).toBe("actor_failed");
    });
    expect(n).toBe(1);
    n = 0;
    await withTmpDir(async (dir) => {
      expect((await apifyMedia.fetchMedia({ shortcode: "SC1", bicim: "reels" }, dir, { beforeRetry: async () => true })).reason).toBe("actor_failed");
    });
    expect(n).toBe(2);
    vi.stubEnv("APIFY_TOKEN", "");
    n = 0;
    await withTmpDir(async (dir) => {
      expect((await apifyMedia.fetchMedia({ shortcode: "SC1", bicim: "reels" }, dir)).durum).toBe("kismi");
    });
    expect(n).toBe(0);
  });

  it("karusel childPosts indirilir", async () => {
    vi.stubEnv("APIFY_TOKEN", "tok");
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("apify.com") ? json([{ childPosts: [{ displayUrl: "https://scontent.cdninstagram.com/1.jpg" }, { displayUrl: "https://scontent.cdninstagram.com/2.jpg" }] }]) : new Response(jpgBytes(16), { status: 200 }),
    );
    await withTmpDir(async (dir) => {
      const r = await apifyMedia.fetchMedia({ shortcode: "SC2", bicim: "carousel" }, dir);
      expect(r.imagePaths).toHaveLength(2);
      expect(r.apify.slayt_sayisi).toBe(2);
    });
  });
});

describe("indirme güvenliği (SSRF) ve ffmpeg girdi sertleştirmesi", () => {
  const OK = "https://scontent.cdninstagram.com/v.mp4";

  it("izin listesi: yalnız https + cdninstagram.com / fbcdn.net", () => {
    for (const u of [OK, "https://video-ams4-1.xx.fbcdn.net/a.mp4"]) expect(allowedMediaUrl(u)).not.toBeNull();
    for (const u of [
      "http://scontent.cdninstagram.com/v.mp4", "https://169.254.169.254/latest/meta-data", "https://localhost/x", "https://evil.com/x",
      "https://cdninstagram.com.evil.com/x", "https://evilcdninstagram.com/x", "https://scontent.cdninstagram.com:8443/x", "https://u:p@scontent.cdninstagram.com/x",
      "file:///etc/passwd", "not a url",
    ]) expect(allowedMediaUrl(u)).toBeNull();
  });

  it("izin dışı adres: fetch çağrılmaz", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await withTmpDir(async (dir) => {
      expect(await download("https://169.254.169.254/x", join(dir, "x"))).toEqual({ ok: false, reason: "download_failed" });
    });
    expect(f).not.toHaveBeenCalled();
  });

  it("redirect manual: izinli yönlendirme izlenir, izin dışı hedefe gidilmez", async () => {
    const seen: { url: string; redirect?: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      seen.push({ url, redirect: init?.redirect });
      if (url === OK) return new Response("", { status: 302, headers: { location: "https://other.fbcdn.net/v2.mp4" } });
      if (url === "https://other.fbcdn.net/v2.mp4") return new Response(mp4Bytes(32), { status: 200 });
      return new Response("", { status: 200 });
    });
    await withTmpDir(async (dir) => {
      expect(await download(OK, join(dir, "a"))).toEqual({ ok: true, bytes: 32 });
    });
    expect(seen.every((s) => s.redirect === "manual")).toBe(true);
    seen.length = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      seen.push({ url });
      return new Response("", { status: 302, headers: { location: "http://169.254.169.254/latest" } });
    });
    await withTmpDir(async (dir) => {
      expect(await download(OK, join(dir, "b"))).toEqual({ ok: false, reason: "download_failed" });
    });
    expect(seen.map((s) => s.url)).toEqual([OK]); // metadata adresine istek yok
  });

  it("ilk bayt (magic) uyuşmazsa reddedilir (HTML, HLS listesi); görsel türü ayrı", async () => {
    vi.stubGlobal("fetch", async () => new Response("<html>#EXTM3U".padEnd(64, " "), { status: 200 }));
    await withTmpDir(async (dir) => {
      expect(await download(OK, join(dir, "c"))).toEqual({ ok: false, reason: "download_failed" });
      expect(await download("https://x.fbcdn.net/i.jpg", join(dir, "d"), "image")).toEqual({ ok: false, reason: "download_failed" });
    });
    vi.stubGlobal("fetch", async () => new Response(jpgBytes(32), { status: 200 }));
    await withTmpDir(async (dir) => {
      expect((await download("https://x.fbcdn.net/i.jpg", join(dir, "e"), "image")).ok).toBe(true);
      expect((await download("https://x.fbcdn.net/i.jpg", join(dir, "f"), "video")).ok).toBe(false); // video bekleniyordu
    });
  });

  it("apify kaynağı yapılandırma: token yoksa isConfigured false", () => {
    vi.stubEnv("APIFY_TOKEN", "");
    expect(apifyMedia.isConfigured!()).toBe(false);
    vi.stubEnv("APIFY_TOKEN", "t");
    expect(apifyMedia.isConfigured!()).toBe(true);
  });

  it("ffmpeg/ffprobe: HLS/URL listesi içeren sahte .mp4 başka kaynağa gitmeden invalid_media", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await withTmpDir(async (dir) => {
      const bad = join(dir, "evil.mp4");
      await writeFile(bad, "#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n#EXTINF:1,\nhttp://127.0.0.1:1/x\n");
      await expect(measureLocal(bad, dir)).rejects.toMatchObject({ code: "invalid_media" });
    });
    expect(f).not.toHaveBeenCalled();
  });
});
