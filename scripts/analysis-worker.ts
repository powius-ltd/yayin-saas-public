// Video analizi işçisi (ayrı süreç): DB kuyruğunu çeker. Kullanım:
//   npx vite-node --config vitest.config.ts scripts/analysis-worker.ts [--once] [--no-sweep]
// Ortam: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (+ MEDIA_SOURCE, VIDEO_AI_SOURCE; varsayılan fixture).
import { createAdminClient } from "../src/lib/supabase/admin";
import { runWorker } from "../src/lib/analysis/worker";

const once = process.argv.includes("--once");
const sweep = !process.argv.includes("--no-sweep"); // --no-sweep: yalnız kuyruğu işle, otomatik iş açma
const ctl = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => ctl.abort());

runWorker(createAdminClient(), { once, sweep, signal: ctl.signal })
  .then((s) => {
    console.log(JSON.stringify(s));
  })
  .catch((e) => {
    console.error("analysis worker failed", e instanceof Error ? e.message : e);
    process.exit(1);
  });
