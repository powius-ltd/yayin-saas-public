import { QUALITY_BAND, QUALITY_COMPETITORS_FULL, QUALITY_D, QUALITY_FIELD_W, QUALITY_FRESH } from "./config";

export type QualityField = keyof typeof QUALITY_FIELD_W;
export type FieldSrc = "user" | "ai" | "empty";
export type FieldState = Partial<Record<QualityField, { src: FieldSrc; at?: string | null }>>;
export type QualityBand = "generic" | "personal" | "full";

export type QualityInput = {
  igUsername: string | null;
  fieldState: FieldState;
  approvedCompetitors: number;
  now: Date | string | number;
};
export type QualityResult = {
  quality: number; // 0-100
  band: QualityBand;
  freshness: number;
  hint: { field: QualityField; gain: number } | null;
};

const TOTAL_W = Object.values(QUALITY_FIELD_W).reduce((a, b) => a + b, 0);

function dOf(field: QualityField, inp: QualityInput): number {
  if (field === "account") return inp.igUsername ? QUALITY_D.user : 0;
  if (field === "competitors") return Math.min(1, inp.approvedCompetitors / QUALITY_COMPETITORS_FULL);
  return QUALITY_D[inp.fieldState[field]?.src ?? "empty"];
}

function freshnessOf(inp: QualityInput): number {
  const now = new Date(inp.now).getTime();
  const times = Object.values(inp.fieldState)
    .filter((f) => f?.src === "user" && f.at)
    .map((f) => new Date(f!.at as string).getTime());
  if (!times.length) return 1;
  const days = (now - Math.max(...times)) / 86_400_000;
  return QUALITY_FRESH.find((b) => days <= b.maxDays)!.f;
}

export function profileQuality(inp: QualityInput): QualityResult {
  const fields = Object.keys(QUALITY_FIELD_W) as QualityField[];
  const freshness = freshnessOf(inp);
  let sum = 0;
  let best: { field: QualityField; gap: number } | null = null;
  for (const f of fields) {
    const d = dOf(f, inp);
    sum += QUALITY_FIELD_W[f] * d;
    const gap = QUALITY_FIELD_W[f] * (1 - d);
    if (gap > 0 && (!best || gap > best.gap)) best = { field: f, gap };
  }
  const quality = Math.round(((100 * sum) / TOTAL_W) * freshness);
  const band: QualityBand = quality >= QUALITY_BAND.full ? "full" : quality >= QUALITY_BAND.personal ? "personal" : "generic";
  const hint = best ? { field: best.field, gain: Math.round(((100 * best.gap) / TOTAL_W) * freshness) } : null;
  return { quality, band, freshness, hint };
}
