import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE, adminClient, expectNoHorizontalScroll, login, runAnalysisWorker } from "./helpers";

const SHOTS = "docs/isler/14-icerik-analizi/shots";
mkdirSync(SHOTS, { recursive: true });
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" fill="#ccc"/></svg>`;

// Hidrasyondan önceki tıklama panel açmaz (yükte yarış): açılana dek tekrar dene.
async function openPanel(page: Page, node: string, panel: string) {
  await expect(async () => {
    await page.getByTestId(node).click();
    await expect(page.getByTestId(panel)).toHaveClass(/\bon\b/, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  return page.getByTestId(panel);
}

test("video analizi: rakip ve kendi videoda kart, iki tablo, sağlık notu, kota, İngilizce", async ({ page }, info) => {
  const w = info.project.name;
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("https://cdn.example.test/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: SVG }));
  const admin = adminClient();
  const email = `analiz-${w}-${Date.now()}@example.com`;
  await login(page, email);
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const user = users.users.find((u) => u.email === email)!;
  const ws = ((await admin.from("members").select("workspace_id").eq("user_id", user.id).single()).data as { workspace_id: string }).workspace_id;
  const jobIds = async (source: "competitor" | "own") =>
    ((await admin.from("analysis_jobs").select("id").eq("workspace_id", ws).eq("source", source)).data ?? []).map((j) => j.id as string);
  const card = page.getByTestId("video-card");

  await test.step("rakip outlier → Bu videoyu analiz et → sırada", async () => {
    await page.getByTestId("competitors-add").click();
    await page.locator("#competitor-username").fill("atolyenova");
    await page.getByTestId("competitor-submit").click();
    await expect(page.getByTestId("outlier-list")).toBeVisible({ timeout: 30_000 });
    // Sahte veride biçim ve outlier sayısı rastgele: en çok beğenilen 3 gönderiyi görünür Reels outlier yap (düğme yalnız Reels/karuselde).
    const { data: comp } = await admin.from("competitors").select("id").eq("workspace_id", ws).single();
    const { data: posts } = await admin.from("competitor_posts").select("id").eq("competitor_id", comp!.id).order("like_count", { ascending: false }).limit(3);
    expect(posts!.length).toBe(3);
    await admin.from("competitor_posts").update({ is_outlier: false }).eq("competitor_id", comp!.id);
    await admin.from("competitor_posts").update({ media_type: "VIDEO", is_outlier: true, flags: [], outlier_ratio: 3, rank_score: 3 }).in("id", posts!.map((p) => p.id));
    await page.reload();
    const panel = await openPanel(page, "competitors-node", "competitors-panel");
    const req = panel.getByTestId("analyze-request");
    await expect(req).toHaveCount(3);
    await expect(req.first()).toHaveText("Bu videoyu analiz et");
    await req.first().click();
    await expect(panel.getByTestId("analyze-status").first()).toHaveText("Sırada");
    await panel.screenshot({ path: `${SHOTS}/rakip-sirada-${w}.png` });
    for (let i = 0; i < 2; i++) {
      await panel.getByTestId("analyze-request").first().click();
      await expect(panel.getByTestId("analyze-status")).toHaveCount(2 + i);
    }
  });

  await test.step("işçi → hazır → kart (kanca, açı, anatomi, sahneler, ses, CTA, kaynak işareti)", async () => {
    await runAnalysisWorker(await jobIds("competitor"));
    const panel = page.getByTestId("competitors-panel");
    await expect(panel.getByTestId("analysis-open")).toHaveCount(3, { timeout: 30_000 });
    await panel.getByTestId("analysis-open").first().click();
    await expect(card).toBeVisible();
    await expect(card.getByTestId("hook-said")).toHaveText("Bunu biliyor muydun?");
    await expect(card.getByTestId("card-idea")).toContainText("Sahte açı");
    await expect(card.getByTestId("card-meta")).toContainText("rakip videosu");
    await expect(card.getByTestId("anatomy-section").first()).toContainText("Kanca");
    await expect(card.getByTestId("anatomy-ratio")).toContainText("Değer payı");
    await expect(card.getByTestId("scene")).not.toHaveCount(0);
    await expect(card.getByTestId("card-audio")).toContainText("Müzik");
    await expect(card.locator('[data-mark="olcum"]').first()).toBeVisible();
    await expect(card.locator('[data-mark="model"]').first()).toBeVisible();
    await expect(card.getByTestId("card-foot")).toHaveText("Betimdir; puan ya da tahmin değil. Model gözlemleri hatalı olabilir.");
    await expect(card.getByTestId("metric-strip")).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/kart-rakip-${w}.png` });
    await card.getByTestId("card-anatomy").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/kart-anatomi-${w}.png` });
    await card.getByTestId("card-cta").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/kart-ses-cta-${w}.png` });
    await page.keyboard.press("Escape"); // yalnız kart kapanır, panel açık kalır
    await expect(card).toHaveCount(0);
    await expect(panel).toHaveClass(/\bon\b/);
  });

  await test.step("Rakiplerinin tutanları tablosu: k/n, az örnek, satır → gönderiler", async () => {
    const table = page.getByTestId("pattern-competitor");
    await table.scrollIntoViewIfNeeded();
    await expect(table.getByTestId("pattern-sub")).toContainText("3 gönderide sayım; neden-sonuç değil");
    await expect(table.getByTestId("pattern-low")).toHaveText("az örnek (n=3)");
    await expect(table.getByTestId("pattern-k").first()).toHaveText("3/3");
    await expect(table.getByText("ort. 1,5 sn").first()).toBeVisible();
    await table.getByTestId("pattern-row").first().getByRole("button").click();
    await expect(table.getByTestId("pattern-posts").getByRole("button")).toHaveCount(3);
    await page.getByTestId("competitors-panel").screenshot({ path: `${SHOTS}/tablo-rakip-${w}.png` });
    await page.keyboard.press("Escape");
  });

  await test.step("kendi Reels → aynı kart + metrik şeridi; Senin tutanların", async () => {
    await page.getByTestId("content-connect").click();
    await expect(page.getByTestId("content-summary")).toHaveText("14 Reels · 1 öne çıkan", { timeout: 30_000 });
    const { data: conn } = await admin.from("connections").select("id").eq("workspace_id", ws).single();
    const { data: items } = await admin.from("content_items").select("id").eq("connection_id", conn!.id).order("outlier_ratio", { ascending: false, nullsFirst: false }).limit(2);
    await admin.from("content_items").update({ outlier_ratio: 2.5 }).in("id", items!.map((i) => i.id)); // tablo için 2 tutan
    await page.reload();
    const panel = await openPanel(page, "content-node", "content-panel");
    const top = panel.getByTestId("content-top");
    for (let i = 0; i < 2; i++) {
      await top.locator("li").nth(i).getByTestId("analyze-request").click();
      await expect(top.locator("li").nth(i).getByTestId("analyze-status")).toHaveText(/Sırada|İnceleniyor/);
    }
    await runAnalysisWorker(await jobIds("own"));
    await expect(top.getByTestId("analysis-open")).toHaveCount(2, { timeout: 30_000 });
    await top.getByTestId("analysis-open").first().click();
    await expect(card.getByTestId("metric-strip")).toContainText("İzlenme");
    await expect(card.getByTestId("card-meta")).toContainText("senin videon");
    await expect(card.getByTestId("hook-said")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/kart-kendi-${w}.png` });
    await page.keyboard.press("Escape");
    const table = panel.getByTestId("pattern-own");
    await table.scrollIntoViewIfNeeded();
    await expect(table.getByTestId("pattern-k").first()).toHaveText("2/2");
    await expect(table.getByTestId("pattern-low")).toHaveText("az örnek (n=2)");
    await panel.screenshot({ path: `${SHOTS}/tablo-kendi-${w}.png` });
    await page.keyboard.press("Escape");
  });

  await test.step("sağlık profili: risk öğesi gri not (kart + tablo)", async () => {
    await admin.from("business_profiles").upsert({ workspace_id: ws, health_segment: true });
    const { data: jobs } = await admin.from("analysis_jobs").select("id, card").eq("workspace_id", ws).eq("source", "own");
    for (const j of jobs ?? []) await admin.from("analysis_jobs").update({ card: { ...j.card, risk: ["once_sonra"] } }).eq("id", j.id);
    await page.reload();
    const panel = await openPanel(page, "content-node", "content-panel");
    const table = panel.getByTestId("pattern-own");
    await expect(table.getByTestId("pattern-health")).toContainText("Sağlık hesaplarında kullanılamaz");
    await expect(table.locator(".an-prow.is-health")).toHaveCount(1);
    await table.scrollIntoViewIfNeeded();
    await panel.screenshot({ path: `${SHOTS}/saglik-tablo-${w}.png` });
    await panel.getByTestId("analysis-open").first().click();
    await expect(card.getByTestId("health-note")).toContainText("sağlık hesaplarında kullanılamaz");
    await page.screenshot({ path: `${SHOTS}/saglik-kart-${w}.png` });
    await page.keyboard.press("Escape");
  });

  await test.step("kota dolu: düğme yerine tek cümle", async () => {
    const month = new Date().toISOString().slice(0, 8) + "01";
    await admin.from("usage_monthly").upsert({ workspace_id: ws, month, analyses: 40, estimated: true });
    await page.reload();
    const panel = await openPanel(page, "content-node", "content-panel");
    await expect(panel.getByTestId("analyze-quota").first()).toHaveText("Bu ayın video analizi hakkı doldu; ay başında yenilenir.");
    await expect(panel.getByTestId("analyze-request")).toHaveCount(0);
    await panel.getByTestId("content-top").scrollIntoViewIfNeeded();
    await panel.screenshot({ path: `${SHOTS}/kota-dolu-${w}.png` });
    await page.keyboard.press("Escape");
    await expectNoHorizontalScroll(page);
  });

  await test.step("İngilizce", async () => {
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: E2E_BASE }]);
    await page.reload();
    const panel = await openPanel(page, "content-node", "content-panel");
    await expect(panel.getByTestId("analyze-quota").first()).toContainText("allowance is used up");
    await expect(panel.getByTestId("pattern-own")).toContainText("Your top posts");
    await panel.getByTestId("analysis-open").first().click();
    await expect(card.getByTestId("card-foot")).toHaveText("A description, not a score or a prediction. Model observations may be wrong.");
    await expect(card.getByTestId("card-meta")).toContainText("your video");
    await page.screenshot({ path: `${SHOTS}/kart-en-${w}.png` });
    await page.keyboard.press("Escape");
    await expectNoHorizontalScroll(page);
  });

  expect(errors, "konsol hatası").toEqual([]);
});
