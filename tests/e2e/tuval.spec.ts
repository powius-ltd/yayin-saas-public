import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const SHOTS = "docs/isler/15-arayuz-v2/shots";

test("tuval: örnek durum, darboğaz, pan, gerçek bağlantı + panel", async ({ page }, info) => {
  const w = info.project.name;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, `tuval-${w}-${Date.now()}@example.com`);

  await test.step("boş durum: kurulmamış kutular, İş sağlığı gizli, bant bağla der", async () => {
    await expect(page.getByTestId("tuval")).toBeVisible();
    await expect(page.getByTestId("flow-node-content")).toHaveAttribute("data-state", "initial");
    await expect(page.locator(".health")).toHaveCount(0);
    await expect(page.getByTestId("flow-node-request")).toContainText("Talep (WhatsApp / e-posta)");
    await page.screenshot({ path: `${SHOTS}/tuval-bos-${w}.png` });
  });

  await test.step("örnek: çalışıyor + darboğaz", async () => {
    await page.goto("/?demo=1");
    await expect(page.getByTestId("flow-node-content")).toHaveAttribute("data-state", "loading");
    await expect(page.locator(".react-flow__edge-textwrapper, .react-flow__edgelabel-renderer").first()).toBeAttached();
    await expect(page.getByText(/%\d+\s*darboğaz/)).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/tuval-calisan-darbogaz-${w}.png` });
  });

  await test.step("pan sonrası", async () => {
    if (w === "412") {
      expect(await page.locator(".react-flow__pane").evaluate((el) => getComputedStyle(el).touchAction)).toBe("pan-y");
      await page.getByTestId("touch-pan").click();
      expect(await page.locator(".react-flow__pane").evaluate((el) => getComputedStyle(el).touchAction)).toBe("none");
    }
    const box = (await page.locator(".react-flow__pane").boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const before = await page.locator(".react-flow__viewport").getAttribute("style");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 80, y - 120, { steps: 8 });
    await page.mouse.up();
    expect(await page.locator(".react-flow__viewport").getAttribute("style")).not.toBe(before);
    await page.screenshot({ path: `${SHOTS}/tuval-pan-${w}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  await test.step("gerçek bağlantı: kutu → panel tuvalin dışında", async () => {
    await page.goto("/");
    // Hidrasyondan önceki tıklama bağlamaz (yükte yarış): kutu görünene dek tekrar dene.
    await expect(async () => {
      await page.getByTestId("content-connect").click({ timeout: 2_000 });
      await expect(page.getByTestId("content-node")).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    await page.getByTestId("content-node").click();
    const panel = page.getByTestId("content-panel");
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((el) => !!el.closest(".tuval, .react-flow"))).toBe(false);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/tuval-panel-${w}.png` });
  });
  expect(errors).toEqual([]);
});
