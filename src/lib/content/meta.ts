import { ContentFetchError, type ContentFetcher } from "./types";

// Taslak (CONTENT_SOURCE=meta): Instagram Login ile doğrudan Graph API; Tech Provider/App Review gerektirir, ayrı pakette.
// Şimdilik her çağrı not_configured atar.
export const metaFetcher: ContentFetcher = {
  async fetchOwn() {
    throw new ContentFetchError("not_configured", "Meta connection is not available yet");
  },
};
