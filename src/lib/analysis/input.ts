import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnalysisSource } from "./types";

export type AnalysisInput = {
  shortcode: string;
  bicim: "reels" | "carousel";
  aciklama: string;
  workspaceId: string;
};

export type InputErrorCode = "not_found" | "unsupported" | "no_shortcode";

export class AnalysisInputError extends Error {
  constructor(
    public code: InputErrorCode,
    message: string,
  ) {
    super(message);
  }
}

// instagram.com/{p|reel|reels|tv}/<shortcode>/ ; başka biçim null.
export function shortcodeOf(permalink: string | null | undefined): string | null {
  if (!permalink) return null;
  const m = permalink.match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

const COMPETITOR_FORMAT: Record<string, AnalysisInput["bicim"]> = { VIDEO: "reels", CAROUSEL_ALBUM: "carousel" };
const OWN_FORMAT: Record<string, AnalysisInput["bicim"]> = { REELS: "reels", VIDEO: "reels", CAROUSEL: "carousel" };

type Row = { workspace_id: string; permalink: string | null; caption: string | null; media_type: string | null; external_id: string };

// Tek motor, iki kaynak: kaynak yalnız hangi tablodan okunacağını seçer; çıktı biçimi aynı.
export async function loadInput(admin: SupabaseClient, args: { source: AnalysisSource; postId: string }): Promise<AnalysisInput> {
  const table = args.source === "competitor" ? "competitor_posts" : "content_items";
  const { data, error } = await admin
    .from(table)
    .select("workspace_id, permalink, caption, media_type, external_id")
    .eq("id", args.postId)
    .maybeSingle();
  if (error || !data) throw new AnalysisInputError("not_found", "Post not found");
  const row = data as Row;
  const bicim = (args.source === "competitor" ? COMPETITOR_FORMAT : OWN_FORMAT)[row.media_type ?? ""];
  if (!bicim) throw new AnalysisInputError("unsupported", "Only Reels and carousels can be analyzed");
  const shortcode = shortcodeOf(row.permalink);
  if (!shortcode) throw new AnalysisInputError("no_shortcode", "Post has no usable link");
  return { shortcode, bicim, aciklama: row.caption ?? "", workspaceId: row.workspace_id };
}
