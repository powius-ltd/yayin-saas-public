import type { Frequency } from "./types";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const MAX_ATTEMPTS = 3;
export const MAX_COMPETITORS = 5;

const INTERVAL: Record<Frequency, number> = { daily: DAY, weekly: 7 * DAY, monthly: 30 * DAY };

// Bilinmeyen ya da çözülmemiş sıklık ('auto' dahil) güvenli varsayılana (haftalık) düşer; geçersiz tarih üretmez.
export const DEFAULT_INTERVAL = 7 * DAY;

// 'auto': son gönderi ≤7 gün → 7, 8-30 gün → 14, >30 gün → 30 gün; bilinmiyor → 7 (tahmin).
export function autoIntervalDays(lastPostAt: string | null | undefined, now: Date): number {
  if (!lastPostAt) return 7; // bilinmiyor: güvenli varsayılan (haftalık)
  const ageDays = (now.getTime() - new Date(lastPostAt).getTime()) / DAY;
  return ageDays <= 7 ? 7 : ageDays <= 30 ? 14 : 30;
}

export function nextRunAfterSuccess(freq: Frequency | string, now: Date, lastPostAt?: string | null): Date {
  if (freq === "auto") return new Date(now.getTime() + autoIntervalDays(lastPostAt, now) * DAY);
  return new Date(now.getTime() + (INTERVAL[freq as Frequency] ?? DEFAULT_INTERVAL));
}

// Hata sonrası: 1. deneme 15 dk, 2. 60 dk sonra; 3. başarısızlıkta vazgeçilir, normal sıklığa dönülür.
const RETRY_MIN = [15, 60];
export function nextRunAfterFailure(freq: Frequency | string, attemptsAfter: number, now: Date): { next: Date; gaveUp: boolean } {
  if (attemptsAfter >= MAX_ATTEMPTS) return { next: nextRunAfterSuccess(freq, now), gaveUp: true };
  return { next: new Date(now.getTime() + RETRY_MIN[attemptsAfter - 1] * MIN), gaveUp: false };
}
