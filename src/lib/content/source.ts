import { metaFetcher } from "./meta";
import type { ContentFetcher } from "./types";
import { zernioFetcher } from "./zernio";
import { zernioFixtureFetcher } from "./zernio-fixture";

// CONTENT_SOURCE=zernio-fixture | zernio | meta (varsayılan zernio-fixture).
export const SOURCES: Record<string, ContentFetcher> = {
  "zernio-fixture": zernioFixtureFetcher,
  zernio: zernioFetcher,
  meta: metaFetcher,
};

export function getContentFetcher(): ContentFetcher {
  return SOURCES[process.env.CONTENT_SOURCE ?? ""] ?? zernioFixtureFetcher;
}
