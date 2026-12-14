import {
  ACTIVITY_POSTS_FULL, CAND_W, FILTER_MIN_FOLLOWERS, FILTER_MIN_REALNESS, FILTER_STALE_DAYS, LANG_UNKNOWN,
  PICK_SIMILAR, PICK_TARGET, SEED_MULTI, SEED_SINGLE, SIZE_DECAY, SIZE_SIMILAR_MAX, SIZE_SIMILAR_MIN, SIZE_TARGET_MAX,
} from "./config";
import { jaccard } from "./text";

export type CandidateGroup = "similar" | "target";
export type ReasonKey = keyof typeof CAND_W;

export type UserSide = { username: string; followers: number; keywords: string[]; hashtags: string[]; language: string | null };
export type CandidateInput = {
  username: string;
  followers: number;
  keywords: string[]; // stemKeywords çıktısı
  hashtags: string[];
  language: string | null;
  postsLast30: number;
  lastPostAt: string | null;
  isPrivate: boolean;
  seeds: string[];
  realness: number | null; // G_a, bilinmiyorsa null
};
// Nedene özgü somut veri: ortak kelime/hashtag sayısı, ortak hashtag'ler (≤2), gönderi/kaynak sayısı, boyut oranı.
export type ReasonDetail = { n?: number; terms?: string[]; ratio?: number };
export type CandidateScore = {
  username: string;
  score: number; // 0-1
  group: CandidateGroup;
  ratio: number;
  parts: Record<ReasonKey, number>;
  reasons: { key: ReasonKey; value: number; detail: ReasonDetail }[]; // en büyük 2 ağırlıklı bileşen
  seeds: string[];
};
export type PickContext = { now: Date | string | number; self: string; monitored: Iterable<string>; rejected: Iterable<string> };

export function sizeFit(r: number): number {
  if (r >= SIZE_SIMILAR_MIN && r <= SIZE_TARGET_MAX) return 1;
  const bound = r < SIZE_SIMILAR_MIN ? SIZE_SIMILAR_MIN : SIZE_TARGET_MAX;
  return Math.exp(-Math.abs(Math.log(r / bound)) / SIZE_DECAY);
}

export function groupOf(r: number): CandidateGroup {
  return r <= SIZE_SIMILAR_MAX ? "similar" : "target";
}

function reasonDetail(key: ReasonKey, c: CandidateInput, u: UserSide, ratio: number): ReasonDetail {
  const shared = (a: string[], b: string[]) => { const B = new Set(b); return [...new Set(a)].filter((x) => B.has(x)); };
  switch (key) {
    case "keywords": return { n: shared(c.keywords, u.keywords).length };
    case "hashtags": { const t = shared(c.hashtags, u.hashtags); return { n: t.length, terms: t.slice(0, 2) }; }
    case "size": return { ratio: Math.round(ratio * 10) / 10 };
    case "seeds": return { n: c.seeds.length };
    case "activity": return { n: c.postsLast30 };
    default: return {};
  }
}

export function candidateScore(c: CandidateInput, u: UserSide): CandidateScore {
  const ratio = c.followers / Math.max(u.followers, 1);
  const lang = c.language == null || u.language == null ? LANG_UNKNOWN : c.language === u.language ? 1 : 0;
  const parts: Record<ReasonKey, number> = {
    keywords: jaccard(c.keywords, u.keywords),
    hashtags: jaccard(c.hashtags, u.hashtags),
    size: sizeFit(ratio),
    language: lang,
    seeds: c.seeds.length >= 2 ? SEED_MULTI : c.seeds.length === 1 ? SEED_SINGLE : 0,
    activity: Math.min(1, c.postsLast30 / ACTIVITY_POSTS_FULL),
  };
  const keys = Object.keys(CAND_W) as ReasonKey[];
  const score = keys.reduce((s, k) => s + CAND_W[k] * parts[k], 0);
  const reasons = keys
    .map((key) => ({ key, value: CAND_W[key] * parts[key], detail: reasonDetail(key, c, u, ratio) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 2);
  return { username: c.username, score, group: groupOf(ratio), ratio, parts, reasons, seeds: c.seeds };
}

// Sert filtre: gizli, son gönderi >60 gün, F<1000, G_a<45, kendisi, izlenen, reddedilen.
export function passesHardFilter(c: CandidateInput, ctx: PickContext): boolean {
  const now = new Date(ctx.now).getTime();
  const key = c.username.toLowerCase();
  if (key === ctx.self.toLowerCase()) return false;
  if ([...ctx.monitored].some((m) => m.toLowerCase() === key)) return false;
  if ([...ctx.rejected].some((m) => m.toLowerCase() === key)) return false;
  if (c.isPrivate || c.followers < FILTER_MIN_FOLLOWERS) return false;
  if (!c.lastPostAt || now - new Date(c.lastPostAt).getTime() > FILTER_STALE_DAYS * 86_400_000) return false;
  if (c.realness != null && c.realness < FILTER_MIN_REALNESS) return false;
  return true;
}

// İlk 5 benzer + ilk 3 hedef; eksik grup diğerinden dolar. Sıra: puan azalan.
export function pickSuggestions(cands: CandidateInput[], u: UserSide, ctx: PickContext): CandidateScore[] {
  const scored = cands
    .filter((c) => passesHardFilter(c, ctx))
    .map((c) => candidateScore(c, u))
    .sort((a, b) => b.score - a.score || a.username.localeCompare(b.username));
  const similar = scored.filter((s) => s.group === "similar");
  const target = scored.filter((s) => s.group === "target");
  const total = PICK_SIMILAR + PICK_TARGET;
  const picked = [...similar.slice(0, PICK_SIMILAR), ...target.slice(0, PICK_TARGET)];
  if (picked.length < total) {
    const rest = [...similar.slice(PICK_SIMILAR), ...target.slice(PICK_TARGET)].sort((a, b) => b.score - a.score);
    picked.push(...rest.slice(0, total - picked.length));
  }
  return picked;
}
