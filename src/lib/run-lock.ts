import type { SupabaseClient } from "@supabase/supabase-js";

// Çekme üst süresi (Apify aktörü 120 sn + ağ payı); kilit bundan uzun tutulmaz.
export const FETCH_TIMEOUT_MS = 130_000;
// Süreç çökerse kilit bu süre sonra çözülür (zaman aşımından uzun).
export const LOCK_TTL_MS = 5 * 60_000;

// Süre dolunca `onTimeout()` hatasıyla reddeder (hata türünü çağıran belirler).
export function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(onTimeout()), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// Kilidi tek UPDATE ile alır: zaten kilitli (ve bayat değil) ise 0 satır döner.
// statusColumn=true: tablo `status='running'` ile işaretler (competitors); false: yalnız locked_at (connections).
export async function acquireLock(
  admin: SupabaseClient,
  table: "competitors" | "connections",
  id: string,
  now: Date,
  statusColumn: boolean,
): Promise<boolean> {
  const stale = new Date(now.getTime() - LOCK_TTL_MS).toISOString();
  const lockedAt = now.toISOString();
  const { data } = await admin
    .from(table)
    .update(statusColumn ? { status: "running", locked_at: lockedAt } : { locked_at: lockedAt })
    .eq("id", id)
    .or(statusColumn ? `status.neq.running,locked_at.lt.${stale}` : `locked_at.is.null,locked_at.lt.${stale}`)
    .select("id");
  return (data?.length ?? 0) > 0;
}
