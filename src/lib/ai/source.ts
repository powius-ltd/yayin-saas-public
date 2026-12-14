import { claudeAi } from "./claude";
import { fixtureAi } from "./fixture";
import type { AiSource } from "./types";

// AI_SOURCE=fixture | claude (varsayılan fixture).
export const AI_SOURCES: Record<string, AiSource> = { fixture: fixtureAi, claude: claudeAi };

export function getAiSource(): AiSource {
  return AI_SOURCES[process.env.AI_SOURCE ?? ""] ?? fixtureAi;
}
