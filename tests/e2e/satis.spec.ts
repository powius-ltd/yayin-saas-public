import { readFileSync, mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { login } from "./helpers";

// YAY-21: CSV yükle → Satış kutusunda bu ayın adedi; aynı dosya tekrar → adet aynı; tanınmayan dosya → sütun eşleme.
// Sahte CSV: tests/e2e/fixtures/sales (adresler @example.com). {{D0}} = bugün (İstanbul): ay sınırında da bu aya düşer.
const DIR = "docs/isler/21-satis/galeri";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const fixture = (name: string) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(readFileSync(`tests/e2e/fixtures/sales/${name}`, "utf8").replaceAll("{{D0}}", today)),
});

const inside = async (inner: Locator, outer: Locator) => {
  const a = await inner.boundingBox(), b = (await outer.boundingBox())!;
  return !!a && a.y >= b.y && a.y + a.height <= b.y + b.height && a.x >= b.x && a.x + a.width <= b.x + b.width;
};

// Dikey tuvalde Satış en altta: görünene kadar tuvali yukarı kaydır (dokunmatikte önce "kaydır" düğmesi).
async function revealSales(page: Page) {
  const tuval = page.getByTestId("tuval");
  const node = page.getByTestId("flow-node-sales");
  const touch = page.getByTestId("touch-pan");
  if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) {
    await touch.waitFor(); // istemcide çizilir (hidrasyon sonrası)
    if ((await touch.getAttribute("aria-pressed")) !== "true") await touch.click();
  }
  for (let i = 0; i < 8 && !(await inside(node, tuval)); i++) {
    const b = (await tuval.boundingBox())!;
    await page.mouse.move(b.x + 60, b.y + b.height * 0.8);
    await page.mouse.down();
    await page.mouse.move(b.x + 60, b.y + 100, { steps: 6 });
    await page.mouse.up();
  }
  expect(await inside(node, tuval), `Satış kutusu tuvalde görünür: ${JSON.stringify([await node.boundingBox(), await tuval.boundingBox()])}`).toBe(true);
}

const noHorizontalScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("satış: CSV yükle → kutuda adet; tekrar yükleme çift saymaz; tanınmayan dosya eşlenir", async ({ page }, info) => {
  const w = info.project.name; // "1440" | "412"
  mkdirSync(DIR, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  const panel = page.getByTestId("sales-panel");
  const num = page.getByTestId("sales-num");
  const file = page.getByTestId("sales-file");
  const shot = (name: string) => page.screenshot({ path: `${DIR}/${name}-${w}.png` });
  const close = async () => {
    await page.keyboard.press("Escape");
    await expect(panel).not.toHaveClass(/\bon\b/);
  };

  await login(page, `satis-${w}-${Date.now()}@example.com`);
  await revealSales(page);
  await shot("s01-kutu-bos");

  await test.step("Stripe CSV: 3 ödendi + 1 başarısız", async () => {
    await page.getByTestId("sales-open").click();
    await expect(panel).toHaveClass(/\bon\b/);
    await file.setInputFiles(fixture("stripe-payments.csv"));
    await expect(page.getByTestId("sales-report-inserted")).toHaveText("3 yeni satış eklendi");
    await expect(page.getByTestId("sales-report-errors")).toHaveText("1 satır okunamadı");
    await expect(page.getByTestId("sales-month-count")).toHaveText("3");
    await expect(page.getByTestId("sales-totals")).toContainText("TRY");
    await expect(page.getByTestId("sales-totals")).toContainText("USD");
    await expect(page.getByTestId("sales-unknown-source")).toContainText("3");
    expect(await noHorizontalScroll(page)).toBe(true);
    await shot("s02-panel-yuklendi");
    await close();
    await expect(num).toHaveText("3");
    await revealSales(page);
    await shot("s03-kutu-dolu");
  });

  await test.step("aynı dosya tekrar: adet aynı", async () => {
    await page.getByTestId("sales-node").click();
    await file.setInputFiles(fixture("stripe-payments.csv"));
    await expect(page.getByTestId("sales-report-duplicates")).toHaveText("3 satır zaten vardı, tekrar sayılmadı");
    await expect(page.getByTestId("sales-report-inserted")).toHaveText("0 yeni satış eklendi");
    await expect(page.getByTestId("sales-month-count")).toHaveText("3");
  });

  await test.step("tanınmayan başlık: sütun eşle", async () => {
    await file.setInputFiles(fixture("custom-export.csv"));
    await expect(page.getByTestId("sales-map")).toBeVisible();
    await page.getByTestId("sales-map-date").selectOption({ index: 2 }); // placed_on (0: yok)
    await page.getByTestId("sales-map-email").selectOption({ index: 3 });
    await page.getByTestId("sales-map-amount").selectOption({ index: 4 });
    await page.getByTestId("sales-map-product").selectOption({ index: 5 });
    await page.getByTestId("sales-map-submit").scrollIntoViewIfNeeded();
    await shot("s04-sutun-esle");
    await page.getByTestId("sales-map-submit").click();
    await expect(page.getByTestId("sales-report-inserted")).toHaveText("2 yeni satış eklendi");
    await expect(page.getByTestId("sales-month-count")).toHaveText("5");
    await close();
    await expect(num).toHaveText("5");
  });

  // 768 (tablet, dikey yerleşim, fare): yalnız galeri görüntüsü, 1440 projesinde.
  if (w === "1440") {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(500);
    await revealSales(page);
    await page.screenshot({ path: `${DIR}/s03-kutu-dolu-768.png` });
    await page.getByTestId("sales-node").click();
    await expect(panel).toHaveClass(/\bon\b/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${DIR}/s02-panel-yuklendi-768.png` });
    await close();
  }
  expect(errors, errors.join("\n")).toEqual([]);
});
