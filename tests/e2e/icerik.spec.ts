import { expect, test, type Page } from "@playwright/test";
import { adminClient, E2E_BASE, login } from "./helpers";

const SHOTS = "docs/isler/11-icerik-kutusu/shots";
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" fill="#ccc"/></svg>`;

const noHorizontalScroll = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

// Bağlantının sahte hesap kimliği senaryoyu seçer (acc_demo_small / acc_demo_addon); sunucu ortamına dokunulmaz.
async function setScenario(email: string, accountId: string) {
  const admin = adminClient();
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const user = users.users.find((u) => u.email === email)!;
  const { data: m } = await admin.from("members").select("workspace_id").eq("user_id", user.id).single();
  const { error } = await admin
    .from("connections")
    .update({ external_account_id: accountId, last_run_at: null }) // last_run_at null: 30 günlük tam doldurma
    .eq("workspace_id", m!.workspace_id);
  expect(error).toBeNull();
}

test("içerik kutusu: bağla, panel, küçük hesap, eklenti hatası, kaldır, İngilizce", async ({ page }, info) => {
  const w = info.project.name; // "1440" | "412"
  const email = `icerik-${w}-${Date.now()}@example.com`;
  const node = page.getByTestId("content-node");
  const summary = page.getByTestId("content-summary");
  const panel = page.getByTestId("content-panel");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.route("https://cdn.example.test/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: SVG }));

  await test.step("giriş ve boş kutu", async () => {
    await login(page, email);
    await expect(page.getByTestId("content-connect")).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/harita-bos-${w}.png` });
  });

  await test.step("bağla: 14 Reels kutusu", async () => {
    await page.getByTestId("content-connect").click();
    await expect(summary).toHaveText("14 Reels · 1 öne çıkan");
    await expect(page.getByTestId("content-num")).not.toHaveText("–");
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/harita-dolu-${w}.png` });
  });

  await test.step("panel: özet, takipçi oku, en iyi 5", async () => {
    await node.click();
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("content-stats")).toContainText("İzlenme");
    await expect(page.getByTestId("content-rate")).toHaveText(/^%\d/);
    await expect(page.getByTestId("content-follower-hint")).toHaveCount(0);
    const top = page.getByTestId("content-top").locator("li");
    await expect(top).toHaveCount(5);
    await expect(top.first()).toContainText(/\d+(,\d)? kat/);
    for (const href of await panel.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")))) {
      expect(href).toMatch(/^https:/);
    }
    for (const src of await panel.locator("img").evaluateAll((is) => is.map((i) => i.getAttribute("src")))) {
      expect(src).toMatch(/^https:/);
    }
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/panel-${w}.png` });
  });

  await test.step("küçük hesap (<100 takipçi): takipçi uyarısı", async () => {
    await setScenario(email, "acc_demo_small");
    await panel.getByTestId("content-refresh").click();
    await expect(page.getByTestId("content-follower-hint")).toHaveText("Takipçi verisi için 100 takipçi gerekir");
    await expect(page.getByTestId("content-follower-delta")).toHaveText("–");
    await expect(page.getByTestId("content-rate")).toHaveText("–");
    await page.screenshot({ path: `${SHOTS}/panel-kucuk-${w}.png` });
  });

  await test.step("analitik eklentisi yok: hata metni", async () => {
    await setScenario(email, "acc_demo_addon");
    await panel.getByTestId("content-refresh").click();
    await expect(page.getByTestId("content-panel-error")).toHaveText("Analitik eklentisi gerekli");
    await page.screenshot({ path: `${SHOTS}/panel-hata-${w}.png` });
    await panel.getByRole("button", { name: "Kapat" }).click();
    await expect(summary).toHaveText("Analitik eklentisi gerekli");
    await page.screenshot({ path: `${SHOTS}/harita-hata-${w}.png` });
  });

  await test.step("kaldır: kutu boşa döner", async () => {
    await node.click();
    await panel.getByTestId("content-disconnect").click();
    await panel.getByTestId("content-disconnect-confirm").click();
    await expect(page.getByTestId("content-connect")).toBeVisible();
    await expect(node).toHaveCount(0);
  });

  await test.step("İngilizce", async () => {
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: E2E_BASE }]);
    await page.reload();
    await page.getByTestId("content-connect").click();
    await expect(summary).toHaveText("14 Reels · 1 standout");
    await node.click();
    await expect(panel.getByRole("heading", { name: "Content (Instagram)" })).toBeVisible();
    await expect(page.getByTestId("content-top").locator("li").first()).toContainText(/\d+(\.\d)?x/);
    await page.screenshot({ path: `${SHOTS}/panel-en-${w}.png` });
  });

  expect(errors, "konsol hatası").toEqual([]);
});
