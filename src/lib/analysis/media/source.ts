import { apifyMedia } from "./apify";
import { fixtureMedia } from "./fixture";
import type { MediaSource } from "./types";

// MEDIA_SOURCE=fixture | apify (varsayılan fixture: ağ yok, hesap/anahtar gerekmez).
export const MEDIA_SOURCES: Record<string, MediaSource> = { fixture: fixtureMedia, apify: apifyMedia };

export function getMediaSource(): MediaSource {
  return MEDIA_SOURCES[process.env.MEDIA_SOURCE ?? ""] ?? fixtureMedia;
}
