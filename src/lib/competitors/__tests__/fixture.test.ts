import { describe, expect, it } from "vitest";
import { fixtureFetcher } from "../fixture";
import { scorePosts } from "../outlier";
import { CompetitorFetchError } from "../types";

describe("fixture çekici", () => {
  it("deterministik: aynı ad aynı veri", async () => {
    expect(await fixtureFetcher.fetchCompetitor("atolyenova")).toEqual(await fixtureFetcher.fetchCompetitor("atolyenova"));
  });
  it("farklı ad farklı veri", async () => {
    const a = await fixtureFetcher.fetchCompetitor("atolyenova");
    const b = await fixtureFetcher.fetchCompetitor("baska.hesap");
    expect(a.posts[0].likeCount).not.toBe(b.posts[0].likeCount);
  });
  it("12 gönderi, benzersiz kimlik, en az 1 öne çıkan", async () => {
    const { posts, profile } = await fixtureFetcher.fetchCompetitor("atolyenova");
    expect(posts).toHaveLength(12);
    expect(new Set(posts.map((p) => p.externalId)).size).toBe(12);
    expect(profile.followersCount).toBeGreaterThan(0);
    expect(scorePosts(posts).some((p) => p.isOutlier)).toBe(true);
  });
  it("kişisel hesap not_business hatası verir", async () => {
    await expect(fixtureFetcher.fetchCompetitor("kisisel_ahmet")).rejects.toMatchObject({ code: "not_business" });
    await expect(fixtureFetcher.fetchCompetitor("kisisel_ahmet")).rejects.toBeInstanceOf(CompetitorFetchError);
  });
});
