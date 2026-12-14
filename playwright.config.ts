import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// Dev sunucusu yoksa Playwright başlatır (varsa yeniden kullanır; o zaman aynı ortamla başlatılmış olmalı, bkz. NOTLAR).
export const E2E_ENV = {
  COMPETITOR_SOURCE: "apify-fixture",
  COMPETITOR_FIXTURE_DELAY_MS: "700",
  CRON_SECRET: "e2e-cron-secret",
  CONTENT_SOURCE: "zernio-fixture",
  AI_SOURCE: "fixture", // YAY-13: profil taslağı sahte YZ ile; gerçek Claude çağrısı yok
  MEDIA_SOURCE: "fixture", // YAY-14: video indirme yok (lavfi sentetik video)
  VIDEO_AI_SOURCE: "fixture", // YAY-14: Gemini çağrısı yok
};
// E2E_BASE / E2E_SERVER_CMD: kullanıcının dev sunucusuna (3052) dokunmadan ayrı portta çalıştırmak için
// (ör. `next build` sonrası `npx next start -H 127.0.0.1 -p 3054`).
export const BASE = process.env.E2E_BASE ?? process.env.E2E_BASE_URL ?? "http://127.0.0.1:3052";

// Yüklü Chromium sürümü Playwright'ın beklediğinden farklıysa (yerel önbellek) kabuğu doğrudan göster.
const shell = join(homedir(), ".cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell");
const executablePath = process.env.PW_CHROMIUM_PATH ?? (existsSync(shell) ? shell : undefined);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000, // iki işçi + dev sunucusu derlemesi yükte 90 sn'yi aşıyordu
  expect: { timeout: 15_000 },
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: BASE, locale: "tr-TR", launchOptions: { executablePath } },
  projects: [
    { name: "1440", use: { viewport: { width: 1440, height: 900 } } },
    { name: "412", use: { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: process.env.E2E_SERVER_CMD ?? "npm run dev",
    url: `${BASE}/giris`,
    reuseExistingServer: true,
    timeout: 120_000,
    env: E2E_ENV,
  },
});
