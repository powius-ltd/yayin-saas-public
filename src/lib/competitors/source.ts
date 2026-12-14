import { apifyFetcher } from "./apify";
import { apifyFixtureFetcher } from "./apify-fixture";
import { fixtureFetcher } from "./fixture";
import { metaFetcher } from "./meta";
import type { CompetitorFetcher } from "./types";

// COMPETITOR_SOURCE=fixture | apify-fixture | apify | meta (varsayılan apify-fixture).
export const SOURCES: Record<string, CompetitorFetcher> = {
  fixture: fixtureFetcher,
  "apify-fixture": apifyFixtureFetcher,
  apify: apifyFetcher,
  meta: metaFetcher,
};

export function getFetcher(): CompetitorFetcher {
  return SOURCES[process.env.COMPETITOR_SOURCE ?? ""] ?? apifyFixtureFetcher;
}
