export type CompetitorRow = {
  id: string;
  username: string;
  followers_count: number | null;
  last_run_at: string | null;
  frequency: "daily" | "weekly" | "monthly" | "auto";
  status: "pending" | "ok" | "error" | "running" | "paused";
  last_error: string | null;
  realness: number | null;
  realness_low_conf: boolean;
};

export type OutlierPost = {
  id: string;
  competitor_id: string;
  permalink: string | null;
  posted_at: string | null;
  like_count: number;
  comments_count: number;
  view_count: number | null;
  outlier_ratio: number; // medyan kat
  realness: number | null;
  flags: string[]; // early, low_conf, suspicious, hidden, sales_signal
  rank_score: number | null;
};

// Kutuya yansıyan özet (page.tsx'ten): bekleyen öneri sayısı, kullanım düzeyi, İlham bayrağı.
export type BoxMeta = { pendingCandidates: number; usageLevel: "ok" | "warn" | "full"; inspirationEnabled: boolean };
