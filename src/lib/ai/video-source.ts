import { claudeLocalVideoAi } from "./claude-local";
import { geminiVideoAi } from "./gemini";
import { fixtureVideoAi } from "./video-fixture";
import type { DescribeInput, VideoAiResult, VideoAiSource } from "./video-types";

// VIDEO_AI_SOURCE=fixture | gemini | claude-local (varsayılan fixture: ağ yok, anahtar gerekmez).
// claude-local YALNIZ geliştirme içindir (Claude Code abonelik girişi müşteri trafiğinde kullanılamaz): production'da başlangıçta hata.
export const VIDEO_AI_SOURCES: Record<string, VideoAiSource> = { fixture: fixtureVideoAi, gemini: geminiVideoAi, "claude-local": claudeLocalVideoAi };

export function assertVideoAiAllowed(env: Record<string, string | undefined> = process.env): void {
  if (env.NODE_ENV === "production" && env.VIDEO_AI_SOURCE === "claude-local") {
    throw new Error("VIDEO_AI_SOURCE=claude-local is for development only and cannot run in production.");
  }
}
assertVideoAiAllowed();

export function getVideoAi(): VideoAiSource {
  assertVideoAiAllowed();
  return VIDEO_AI_SOURCES[process.env.VIDEO_AI_SOURCE ?? ""] ?? fixtureVideoAi;
}

export function describeMedia(input: DescribeInput): Promise<VideoAiResult> {
  return getVideoAi().describeMedia(input);
}
