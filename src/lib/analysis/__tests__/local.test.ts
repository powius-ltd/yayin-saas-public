import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MediaError, withTmpDir } from "../ffmpeg";
import { aspectOf, measureImages, measureLocal } from "../local";
import { synthVideo } from "./helpers/synth";

describe("measureLocal (lavfi sentetik video)", () => {
  it("sahne, süre, sessizlik, lufs, kanca kareleri", async () => {
    await withTmpDir(async (dir) => {
      const src = await synthVideo(dir, "a.mp4", { cuts: [1.2, 2.8, 5.0], duration: 7, silence: [2.5, 4.5] });
      const work = join(dir, "w");
      await (await import("node:fs/promises")).mkdir(work);
      const m = await measureLocal(src, work);
      expect(m.sure_sn).toBeGreaterThan(6.8);
      expect(m.sure_sn).toBeLessThan(7.2);
      expect(m.en_boy).toBe("9:16");
      expect(m.ses_var).toBe(true);
      expect(Math.abs(m.sahneler.length - 4)).toBeLessThanOrEqual(1);
      const bounds = m.sahneler.slice(1).map((s) => s.bas);
      for (const t of [1.2, 2.8, 5.0]) expect(bounds.some((b) => Math.abs(b - t) <= 0.2)).toBe(true);
      expect(Math.abs((m.sessizlik_oran ?? 0) - 2 / 7)).toBeLessThanOrEqual(0.05);
      expect(m.lufs).not.toBeNull();
      expect(m.kancaKareleri).toHaveLength(12);
      expect(m.kesme_10sn).toBeGreaterThan(3);
    });
  }, 60_000);

  it("sessiz video ses_var=false", async () => {
    await withTmpDir(async (dir) => {
      const src = await synthVideo(dir, "s.mp4", { cuts: [1], duration: 2, audio: false });
      const m = await measureLocal(src, dir);
      expect(m.ses_var).toBe(false);
      expect(m.lufs).toBeNull();
      expect(m.sessizlik_oran).toBeNull();
    });
  }, 60_000);

  it("bozuk dosya anlaşılır hata verir", async () => {
    await withTmpDir(async (dir) => {
      const bad = join(dir, "bad.mp4");
      await writeFile(bad, "not a video");
      await expect(measureLocal(bad, dir)).rejects.toMatchObject({ code: "invalid_media", message: expect.stringMatching(/not a readable/i) });
      await expect(measureLocal(join(dir, "yok.mp4"), dir)).rejects.toBeInstanceOf(MediaError);
    });
  });

  it("measureImages slayt sayısı ve küçültme", async () => {
    await withTmpDir(async (dir) => {
      const { run, FFMPEG } = await import("../ffmpeg");
      const imgs: string[] = [];
      for (const i of [1, 2]) {
        const p = join(dir, `i${i}.png`);
        await run(FFMPEG, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=1600x2000", "-frames:v", "1", p]);
        imgs.push(p);
      }
      const r = await measureImages(imgs, dir);
      expect(r.slayt_sayisi).toBe(2);
      expect(r.en_boy).toBe("4:5");
      expect(r.kareler).toHaveLength(2);
    });
  }, 30_000);

  it("withTmpDir iş sonunda (hatada da) dizini siler", async () => {
    let seen = "";
    await expect(withTmpDir(async (d) => { seen = d; throw new Error("x"); })).rejects.toThrow("x");
    await expect(readdir(seen)).rejects.toThrow();
  });

  it("aspectOf", () => {
    expect(aspectOf(1080, 1920)).toBe("9:16");
    expect(aspectOf(1000, 700)).toBe("10:7");
  });
});
