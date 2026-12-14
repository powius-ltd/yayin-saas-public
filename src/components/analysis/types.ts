import type { AnalysisCard, AnalysisSource, PostMetrics } from "@/lib/analysis/types";

// Sayfadan (sunucu) istemciye giden serileştirilebilir analiz verisi. Kaynak: analysis_jobs (istemci select, is_member).
export type JobStatus = "queued" | "running" | "done" | "partial" | "failed" | "skipped_quota";

export type JobRow = {
  id: string;
  source: AnalysisSource;
  postId: string; // competitor_post_id ya da content_item_id
  shortcode: string;
  status: JobStatus;
  card: AnalysisCard | null;
};

export type AnalysisData = {
  jobs: JobRow[];
  quotaFull: boolean; // ayın gerçek analiz hakkı doldu (yeni istek sıraya girer ama işlenmez)
  health: boolean; // business_profiles.health_segment
  analyzable: string[]; // Reels/karusel olan gönderi kimlikleri (iki kaynak); diğerlerinde düğme yok
  ownIds: Record<string, string>; // content_items.external_id → id
  sets: { competitor: string[]; own: string[] }; // "Tutanlarda ne var" kümeleri: iş kimlikleri
};

export type OpenCard = { jobId: string; metrics?: PostMetrics };
