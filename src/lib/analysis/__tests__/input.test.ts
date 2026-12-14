import { describe, expect, it } from "vitest";
import { AnalysisInputError, loadInput, shortcodeOf } from "../input";

// Sahte admin istemcisi: from(table).select().eq().maybeSingle()
function fakeAdmin(rows: Record<string, Record<string, unknown>>) {
  const calls: string[] = [];
  const admin = {
    from(table: string) {
      calls.push(table);
      return {
        select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: rows[`${table}:${id}`] ?? null, error: null }) }) }),
      };
    },
  };
  return { admin: admin as never, calls };
}

describe("loadInput", () => {
  const { admin, calls } = fakeAdmin({
    "competitor_posts:c1": { workspace_id: "w1", permalink: "https://www.instagram.com/reel/AbC_1-x/", caption: "kaydet", media_type: "VIDEO", external_id: "9" },
    "content_items:o1": { workspace_id: "w1", permalink: "https://www.instagram.com/p/AbC_1-x/", caption: "kaydet", media_type: "REELS", external_id: "9" },
    "competitor_posts:c2": { workspace_id: "w2", permalink: "https://www.instagram.com/p/car12/", caption: null, media_type: "CAROUSEL_ALBUM", external_id: "8" },
    "content_items:o2": { workspace_id: "w2", permalink: "https://www.instagram.com/p/img12/", caption: "", media_type: "IMAGE", external_id: "7" },
    "content_items:o3": { workspace_id: "w2", permalink: null, caption: "", media_type: "REELS", external_id: "6" },
  });

  it("iki kaynakta aynı girdi biçimi", async () => {
    const a = await loadInput(admin, { source: "competitor", postId: "c1" });
    const b = await loadInput(admin, { source: "own", postId: "o1" });
    expect(a).toEqual({ shortcode: "AbC_1-x", bicim: "reels", aciklama: "kaydet", workspaceId: "w1" });
    expect(b).toEqual(a);
    expect(calls).toEqual(["competitor_posts", "content_items"]);
  });
  it("karusel ve boş açıklama", async () => {
    expect(await loadInput(admin, { source: "competitor", postId: "c2" })).toEqual({ shortcode: "car12", bicim: "carousel", aciklama: "", workspaceId: "w2" });
  });
  it("hatalar", async () => {
    await expect(loadInput(admin, { source: "own", postId: "yok" })).rejects.toMatchObject({ code: "not_found" });
    await expect(loadInput(admin, { source: "own", postId: "o2" })).rejects.toMatchObject({ code: "unsupported" });
    await expect(loadInput(admin, { source: "own", postId: "o3" })).rejects.toBeInstanceOf(AnalysisInputError);
  });
  it("shortcodeOf", () => {
    expect(shortcodeOf("https://www.instagram.com/p/XyZ/?igsh=1")).toBe("XyZ");
    expect(shortcodeOf("https://www.instagram.com/user/reel/Q1/")).toBe("Q1");
    expect(shortcodeOf("https://example.com/x")).toBeNull();
  });
});
