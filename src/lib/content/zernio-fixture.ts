import addon from "./fixtures/zernio/addon.json";
import full from "./fixtures/zernio/full.json";
import small from "./fixtures/zernio/small.json";
import { mapZernio } from "./zernio-map";
import type { ContentFetcher, OwnConnection, OwnFetchResult } from "./types";

// Ağ yok: kayıtlı Zernio yanıtlarını aynı eşlemeyle işler (CONTENT_SOURCE=zernio-fixture).
// CONTENT_FIXTURE_SCENARIO=full | small | addon (varsayılan full); CONTENT_FIXTURE_DELAY_MS yalnız e2e içindir.
const SCENARIOS: Record<string, { _reference_date: string }> = { full, small, addon };
const DAY = 86_400_000;

// Tarihler kayıt gününe göre değil bugüne göre kaydırılır: "son 30 gün" hep dolu kalır.
function rebase<T>(value: T, ref: string, now: Date): T {
  const shift = Math.round((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1) - Date.parse(ref)) / DAY) * DAY;
  const re = (s: string) =>
    s.length === 10
      ? new Date(Date.parse(s) + shift).toISOString().slice(0, 10)
      : new Date(Date.parse(s) + shift).toISOString().replace(".000Z", "Z");
  return JSON.parse(JSON.stringify(value), (k, v) => (typeof v === "string" && (k === "date" || k === "publishedAt") ? re(v) : v));
}

export function fixtureBundle(scenario: string, now: Date = new Date()) {
  const raw = SCENARIOS[scenario] ?? full;
  return rebase(raw, raw._reference_date, now);
}

// Senaryo: CONTENT_FIXTURE_SCENARIO ortamı; yoksa sahte hesap kimliğinin sonekinden (acc_demo_small / acc_demo_addon).
// Sonek yolu e2e içindir: çalışan sunucunun ortamını değiştirmeden bağlantı başına senaryo seçilir.
function scenarioFor(accountId: string | null | undefined): string {
  if (process.env.CONTENT_FIXTURE_SCENARIO) return process.env.CONTENT_FIXTURE_SCENARIO;
  const m = /^acc_demo_(small|addon)$/.exec(accountId ?? "");
  return m ? m[1] : "full";
}

export const zernioFixtureFetcher: ContentFetcher = {
  async fetchOwn(conn?: OwnConnection): Promise<OwnFetchResult> {
    const delay = Number(process.env.CONTENT_FIXTURE_DELAY_MS ?? 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    return mapZernio(fixtureBundle(scenarioFor(conn?.externalAccountId)));
  },
};
