export type PostFormat = "reels" | "carousel" | "image";

// Saf girdi: kaynak (rakip/kendi içerik) eşlemesi bu biçime çevirir. likes null = gizli beğeni.
export type ScorePost = {
  id: string;
  format: PostFormat;
  postedAt: string; // ISO
  likes: number | null;
  comments: number;
  views: number | null; // reels için zorunlu sayılır; yoksa m=0
  saves?: number | null; // opsiyonel; V1 formülü kullanmaz
  shares?: number | null; // opsiyonel; V1 formülü kullanmaz
};

export type Prior = { mu0: number; sigma0: number; qBar: number };

export type ScoreOptions = {
  followers: number;
  now: Date | string | number;
  prior?: Partial<Prior>; // havuz önseli (poolPrior); yoksa config
};

export type Decision = "outlier" | "normal" | "early" | "insufficient";
export type Band = "none" | "blue" | "purple" | "red";

export type PostScore = {
  id: string;
  m: number; // etkileşim ölçüsü
  y: number; // ln(1+m) − ln(1+F)
  n: number; // taban gönderi sayısı (z için kullanılan)
  z: number;
  kat: number | null; // m / medyan(m) — taban yoksa null
  reach: number | null; // m/F, yalnız reels
  quality: number | null; // 0-1, yalnız reels (izlenme + beğeni)
  rank: number;
  decision: Decision;
  lowConfidence: boolean;
  band: Band;
};
