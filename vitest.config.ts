import { defineConfig } from "vitest/config";

// Yalnız birim testleri; tests/e2e Playwright'a ait.
export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: { include: ["src/**/*.test.ts"], testTimeout: 30_000 } // yerel DB + sahte kaynak testleri yükte 5 sn varsayılanını aşıyor,
});
