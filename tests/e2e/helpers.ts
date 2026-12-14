import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import { BASE } from "../../playwright.config";

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:56524";

// Yerel Supabase anahtarları: ortamda yoksa `supabase status` verir.
let cached: Record<string, string> | undefined;
export function localSupabase() {
  if (!cached) {
    cached = {};
    const raw = execSync("supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    for (const line of raw.split("\n")) {
      const m = line.match(/^(\w+)="?(.*?)"?$/);
      if (m) cached[m[1]] = m[2];
    }
  }
  return cached;
}

export function adminClient() {
  const env = localSupabase();
  return createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
}

// Tek kaynak: playwright.config.ts (E2E_BASE / E2E_BASE_URL ortamı, varsayılan 3052).
export const E2E_BASE = BASE;
// "Şimdilik geç" çerezi (src/lib/profile/read.ts SKIP_COOKIE ile aynı): profil yönlendirmesi kapalı.
const SKIP_COOKIE = "yayin_skip_profile";

// Giriş: e-posta formu -> Mailpit API'den sihirli link -> linke git.
// Varsayılan: profil akışı atlanır (eski testler haritada başlar); { profileFlow: true } ile /baslangic'a düşer.
export async function login(page: Page, email: string, opts: { profileFlow?: boolean } = {}) {
  if (!opts.profileFlow) await page.context().addCookies([{ name: SKIP_COOKIE, value: "1", url: E2E_BASE }]);
  await page.goto("/giris");
  await page.locator("#email").fill(email);
  await page.getByRole("button", { name: /link|gönder|send/i }).click();
  await expect(page.getByRole("status")).toBeVisible();

  let link = "";
  for (let i = 0; i < 30 && !link; i++) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
      link = String(msg.Text ?? "").match(/https?:\/\/\S+\/auth\/v1\/verify\S*/)?.[0] ?? "";
    }
    if (!link) await new Promise((r) => setTimeout(r, 300));
  }
  expect(link, "Mailpit'te giriş linki").not.toBe("");
  await page.goto(link);
  await expect(page.getByTestId(opts.profileFlow ? "profile-flow" : "account-menu")).toBeVisible();
}

// Takipçi serisi tohumlama (yalnız test): önbellek hesabı bayat kalır ki servis yeniden çeksin; seri sıçramalı olabilir.
export async function seedFollowerSeries(username: string, followers: number[]) {
  const admin = adminClient();
  await admin.from("ig_accounts").upsert({ username, followers: followers[followers.length - 1], last_fetched_at: new Date(Date.now() - 30 * 86_400_000).toISOString() });
  const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
  await admin.from("ig_follower_series").delete().eq("username", username);
  await admin.from("ig_follower_series").insert(followers.map((f, i) => ({ username, observed_on: day(followers.length - 1 - i), followers: f })));
}

// Yatay kaydırma yok (412 görünümü için).
export async function expectNoHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
}

// YAY-14: analiz işçisini bir kez koştur (sahte medya + sahte YZ, otomatik süpürme yok). Paralel koşuda başka işçi işi
// kilitlemiş olabilir: verilen işler bitene (queued/running değil) dek yeniden koşturur.
export async function runAnalysisWorker(jobIds: string[]) {
  const env = localSupabase();
  const admin = adminClient();
  for (let i = 0; i < 20; i++) {
    execSync("npx vite-node --config vitest.config.ts scripts/analysis-worker.ts --once --no-sweep", {
      stdio: "pipe",
      timeout: 120_000,
      env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: env.API_URL, SUPABASE_SERVICE_ROLE_KEY: env.SERVICE_ROLE_KEY, MEDIA_SOURCE: "fixture", VIDEO_AI_SOURCE: "fixture", STT_SOURCE: "none" },
    });
    const { data } = await admin.from("analysis_jobs").select("status").in("id", jobIds);
    if (data && data.length === jobIds.length && data.every((j) => j.status !== "queued" && j.status !== "running")) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("analysis jobs did not finish");
}
