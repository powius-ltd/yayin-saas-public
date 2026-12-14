// Canlı deneme (YALNIZ geliştirme): 1 Apify profil çağrısı → en çok izlenen N Reels → analyzePost (MEDIA_SOURCE=apify,
// VIDEO_AI_SOURCE=claude-local, STT_SOURCE=elevenlabs) → yerel DB. Kullanım:
//   APIFY_TOKEN=… ELEVENLABS_API_KEY=… npx vite-node --config vitest.config.ts scripts/canli-deneme.ts <kullanici> <cikti.json> [N=3] [tavan$=0.5] [sc1,sc2,…]
// Shortcode listesi verilirse profil çağrısı YAPILMAZ: gönderiler yerel DB'deki competitor_posts satırlarından (önceki denemenin) okunur.
// Anahtarlar yalnız ortamdan; ekrana/dosyaya yazılmaz. Yerel Supabase anahtarları `supabase status -o env`'den.
import { execSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { makeClaudeLocal } from "../src/lib/ai/claude-local";
import { analyzePost } from "../src/lib/analysis/pipeline";
import { allowedMediaUrl } from "../src/lib/analysis/media/apify";
import { COST_PROFILE_USD, monthKey, usage } from "../src/lib/billing/usage";
import { apifyRequest, postActor } from "../src/lib/competitors/apify";

const [username, outPath, nArg, capArg, scArg] = process.argv.slice(2);
const SHORTCODES = scArg ? scArg.split(",").filter(Boolean) : null;
if (!username || !outPath) throw new Error("usage: canli-deneme.ts <username> <out.json> [n] [capUsd]");
const N = Number(nArg ?? 3);
const CAP = Number(capArg ?? 0.5);
Object.assign(process.env, { MEDIA_SOURCE: "apify", VIDEO_AI_SOURCE: "claude-local", STT_SOURCE: "elevenlabs" });
if (!process.env.APIFY_TOKEN || !process.env.ELEVENLABS_API_KEY) throw new Error("APIFY_TOKEN and ELEVENLABS_API_KEY are required");

const env = Object.fromEntries(execSync("supabase status -o env", { stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m![1], m![2]]));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } });

type Post = { shortCode?: string; type?: string; productType?: string; url?: string; caption?: string; videoUrl?: string; videoPlayCount?: number | null; videoViewCount?: number | null; timestamp?: string };

async function workspace(): Promise<string> {
  const email = "canli-deneme@example.test";
  const found = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === email);
  const id = found?.id ?? (await admin.auth.admin.createUser({ email, password: `x-${Date.now()}!`, email_confirm: true })).data.user!.id;
  const { data } = await admin.from("members").select("workspace_id").eq("user_id", id).single();
  return (data as { workspace_id: string }).workspace_id;
}

const month = monthKey(new Date());
const spent = async (ws: string) => (await admin.from("usage_monthly").select("apify_usd, llm_usd, analyses, estimated").eq("workspace_id", ws).eq("month", month).maybeSingle()).data;

async function main() {
  const ws = await workspace();
  const before = await spent(ws);
  if (SHORTCODES) return byShortcodes(ws, before);
  // 1) Tek profil çağrısı (12 son gönderi); bedeli deftere.
  const { url, body } = apifyRequest(username);
  const items = (await postActor(url, body, process.env.APIFY_TOKEN!)) as { latestPosts?: Post[]; username?: string; private?: boolean }[] | null;
  await usage.charge(admin, ws, { apifyUsd: COST_PROFILE_USD, estimated: true });
  const prof = Array.isArray(items) ? items[0] : undefined;
  const posts = (prof?.latestPosts ?? []).filter((p) => p.type === "Video" && p.shortCode);
  const views = (p: Post) => p.videoPlayCount ?? p.videoViewCount ?? 0;
  const top = [...posts].sort((a, b) => views(b) - views(a)).slice(0, N);
  const fieldsSeen = [...new Set((prof?.latestPosts ?? []).flatMap((p) => Object.keys(p)))].sort();
  const hosts = top.map((p) => (p.videoUrl ? new URL(p.videoUrl).hostname : null));
  console.log(JSON.stringify({ profile: Boolean(prof), latest: prof?.latestPosts?.length ?? 0, videos: posts.length, top: top.map((p) => ({ sc: p.shortCode, views: views(p) })), hosts, allowed: top.map((p) => Boolean(p.videoUrl && allowedMediaUrl(p.videoUrl))) }));
  if (top.length === 0) throw new Error("no reels found");
  // O4 izin listesi: CDN alan adı uymuyorsa ücretli medya çağrısı yapılmadan durulur (liste kanıtla güncellenir).
  if (top.some((p) => p.videoUrl && !allowedMediaUrl(p.videoUrl))) throw new Error(`CDN host not in allow list: ${hosts.join(",")}`);

  // 2) Rakip + gönderiler (yerel DB).
  let comp = (await admin.from("competitors").select("id").eq("workspace_id", ws).eq("username", username).maybeSingle()).data as { id: string } | null;
  if (!comp) comp = (await admin.from("competitors").insert({ workspace_id: ws, username }).select("id").single()).data as { id: string };
  await analyzeAll(ws, before, comp.id, top, fieldsSeen);
}

type Usage = Awaited<ReturnType<typeof spent>>;

// Profil çağrısız deneme: shortcode'lar yerel DB'de olmalı (önceki deneme yazdı).
async function byShortcodes(ws: string, before: Usage) {
  const comp = (await admin.from("competitors").select("id").eq("workspace_id", ws).eq("username", username).single()).data as { id: string };
  const rows = (await admin.from("competitor_posts").select("external_id, permalink, caption, posted_at").eq("workspace_id", ws).in("external_id", SHORTCODES!)).data as { external_id: string; permalink: string; caption: string; posted_at: string }[];
  const top: Post[] = SHORTCODES!.map((sc) => rows.find((r) => r.external_id === sc)).filter(Boolean).map((r) => ({ shortCode: r!.external_id, url: r!.permalink, caption: r!.caption, timestamp: r!.posted_at }));
  if (top.length !== SHORTCODES!.length) throw new Error("shortcode not in local DB");
  await analyzeAll(ws, before, comp.id, top, []);
}

async function analyzeAll(ws: string, before: Usage, compId: string, top: Post[], fieldsSeen: string[]) {
  const comp = { id: compId };
  const results = [];
  for (const p of top) {
    const u = await spent(ws);
    const total = Number(u?.apify_usd ?? 0) + Number(u?.llm_usd ?? 0) - (Number(before?.apify_usd ?? 0) + Number(before?.llm_usd ?? 0));
    if (total > CAP) {
      console.log(JSON.stringify({ stop: "cap", total }));
      break;
    }
    let row = (await admin.from("competitor_posts").select("id").eq("workspace_id", ws).eq("external_id", p.shortCode!).maybeSingle()).data as { id: string } | null;
    if (!row) row = (await admin.from("competitor_posts").insert({ competitor_id: comp.id, workspace_id: ws, external_id: p.shortCode, permalink: p.url ?? `https://www.instagram.com/reel/${p.shortCode}/`, media_type: "VIDEO", caption: p.caption ?? "", posted_at: p.timestamp ?? null }).select("id").single()).data as { id: string };
    const sdk: Record<string, unknown> = {};
    const ai = makeClaudeLocal({
      query: (q) => (async function* () {
        const m = await import("@anthropic-ai/claude-agent-sdk");
        for await (const msg of m.query(q as never)) {
          const r = msg as Record<string, unknown>;
          if (r.type === "system" && r.subtype === "init") Object.assign(sdk, { auth: r.apiKeySource, model: r.model });
          if (r.type === "result") Object.assign(sdk, { turns: r.num_turns, notional_usd: r.total_cost_usd, ms: r.duration_ms });
          yield r;
        }
      })(),
    });
    const t0 = Date.now();
    const r = await analyzePost(admin, { source: "competitor", postId: row.id, workspaceId: ws, trigger: "manual" }, { ai });
    const dokum = (await admin.from("post_analysis").select("dokum").eq("shortcode", p.shortCode!).eq("prompt_v", r.card?.prompt_v ?? -1).eq("model_v", r.card?.model ?? "").maybeSingle()).data?.dokum ?? null;
    results.push({ shortcode: p.shortCode, status: r.status, error: r.error ?? null, costUsd: r.costUsd, sn: (Date.now() - t0) / 1000, sdk, card: r.card ?? null, dokum });
    console.log(JSON.stringify({ sc: p.shortCode, status: r.status, error: r.error, costUsd: r.costUsd, sdk }));
  }
  const after = await spent(ws);
  await writeFile(outPath, JSON.stringify({ username, month, fieldsSeen, usageBefore: before, usageAfter: after, results }, null, 2));
  console.log(JSON.stringify({ usageBefore: before, usageAfter: after }));
}

main().catch((e) => {
  console.error("canli-deneme failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
