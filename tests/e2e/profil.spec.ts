import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE, expectNoHorizontalScroll, login } from "./helpers";

const SHOTS = "docs/isler/13-rakip-v2/shots";
const qualityOf = async (p: Page) => Number(((await p.getByTestId("quality-value").textContent()) ?? "").match(/%(\d+)/)?.[1]);
const watch = (p: Page) => {
  const errors: string[] = [];
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  p.on("pageerror", (e) => errors.push(String(e)));
  return errors;
};

test("profil akışı: @hesap, taslak kartlar, onay, 5 rakip, harita", async ({ page }, info) => {
  const w = info.project.name;
  const errors = watch(page);
  const stamp = `${w}-${Date.now()}`;

  await test.step("giriş: profil yoksa /baslangic'a yönlenir; adım 0", async () => {
    await login(page, `profil-${stamp}@example.com`, { profileFlow: true });
    await expect(page).toHaveURL(/\/baslangic$/);
    await expect(page.getByTestId("profile-username-form")).toBeVisible();
    await expect(page.getByTestId("profile-skip")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/profil-adim0-${w}.png` });
    await expectNoHorizontalScroll(page);
  });

  await test.step("geçersiz hesap istemcide yakalanır", async () => {
    await page.locator("#profile-username").fill("iki kelime");
    await page.getByTestId("profile-start").click();
    await expect(page.getByTestId("profile-error")).toContainText("Değer geçersiz");
  });

  await test.step("demo.koc: bekleme metni, sonra 6 kart", async () => {
    await page.locator("#profile-username").fill("@Demo.Koc");
    await page.getByTestId("profile-start").click();
    await expect(page.getByTestId("profile-looking")).toHaveText("Hesabına bakıyorum…");
    await expect(page.getByTestId("card-product")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("profile-account")).toHaveText("@demo.koc");
  });

  const q0 = await test.step("kartlar: taslak etiketi, boş kartlar, 8 aday (5 benzer + 3 hedef)", async () => {
    for (const f of ["product", "audience", "channel"]) {
      await expect(page.getByTestId(`card-${f}`)).toHaveAttribute("data-src", "ai");
      await expect(page.getByTestId(`tag-${f}`)).toHaveText("taslak");
    }
    for (const f of ["price", "goal"]) await expect(page.getByTestId(`tag-${f}`)).toHaveText("boş");
    await expect(page.getByTestId("value-channel")).toContainText("WhatsApp");
    await expect(page.getByTestId("candidate")).toHaveCount(8);
    await expect(page.getByTestId("candidate-group").filter({ hasText: "Benzer" })).toHaveCount(5);
    await expect(page.getByTestId("candidate-group").filter({ hasText: "Hedef" })).toHaveCount(3);
    await expect(page.getByTestId("candidate").first()).toContainText("Neden:");
    await expect(page.getByTestId("quality-value")).toHaveText(/^Öneri kalitesi %\d+$/);
    await expect(page.getByTestId("quality-hint")).toContainText("için:");
    await page.screenshot({ path: `${SHOTS}/profil-kartlar-${w}.png`, fullPage: true });
    await expectNoHorizontalScroll(page);
    return qualityOf(page);
  });

  const q1 = await test.step("✓ Doğru ürünü onaylı yapar, kalite artar", async () => {
    await page.getByTestId("confirm-product").click();
    await expect(page.getByTestId("tag-product")).toHaveText("onaylı");
    await expect.poll(() => qualityOf(page)).toBeGreaterThan(q0);
    return qualityOf(page);
  });

  await test.step("✎ Değiştir: fiyat ve hedef, geçersiz değer reddedilir", async () => {
    await page.getByTestId("change-price").click();
    await page.getByTestId("edit-price").getByRole("radio", { name: "Orta" }).check();
    await page.getByTestId("save-price").click();
    await expect(page.getByTestId("value-price")).toHaveText("Orta");
    await expect(page.getByTestId("tag-price")).toHaveText("onaylı");

    await page.getByTestId("change-goal").click();
    await page.getByTestId("save-goal").click(); // boş hedef: sunucu reddeder
    await expect(page.getByTestId("error-goal")).toContainText("Değer geçersiz");
    await page.locator("#f-sales").fill("12");
    await page.getByTestId("save-goal").click();
    await expect(page.getByTestId("value-goal")).toContainText("Ayda 12 satış");
    await expect.poll(() => qualityOf(page)).toBeGreaterThan(q1);
  });

  await test.step("5 aday seç: 6.sı kilitli; ekle -> 5/5", async () => {
    const boxes = page.getByTestId("candidate").locator("input[type=checkbox]");
    for (let i = 0; i < 5; i++) await boxes.nth(i).check();
    await expect(boxes.nth(5)).toBeDisabled();
    await expect(page.getByTestId("accept-selected")).toContainText("(5)");
    const before = await qualityOf(page);
    await page.getByTestId("accept-selected").click();
    await expect(page.getByTestId("card-competitors").locator(".tag").first()).toHaveText("5/5", { timeout: 30_000 });
    await expect.poll(() => qualityOf(page)).toBeGreaterThan(before);
    await page.screenshot({ path: `${SHOTS}/profil-bitti-${w}.png`, fullPage: true });
  });

  await test.step("harita: kutu özeti, Gerçeklik ort., topbar çipi", async () => {
    await page.getByTestId("profile-back").click();
    await expect(page).toHaveURL(`${E2E_BASE}/`);
    await expect(page.getByTestId("competitors-summary")).toHaveText(/^5 rakip · \d+ öne çıkan gönderi$/);
    await expect(page.getByTestId("competitors-realness")).toHaveText(/^Gerçeklik ort\. \d+$/);
    await expect(page.getByTestId("quality-chip")).toHaveText(/^Öneri kalitesi %\d+$/);
    await page.screenshot({ path: `${SHOTS}/harita-${w}.png` });
    await expectNoHorizontalScroll(page);
  });

  await test.step("panel: her rakipte Gerçeklik rozeti ve alt satır", async () => {
    await page.getByTestId("competitors-node").click();
    await expect(page.getByTestId("realness-badge")).toHaveCount(5);
    await expect(page.getByTestId("realness-note").first()).toHaveText("Sayıların tutarlılığı, takipçi denetimi değil.");
    await expect(page.getByTestId("competitor-list")).toContainText("Otomatik");
    await page.getByTestId("competitors-panel").screenshot({ path: `${SHOTS}/panel-${w}.png` });
    await page.keyboard.press("Escape");
  });

  await test.step("İngilizce", async () => {
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: E2E_BASE }]);
    await page.reload();
    await expect(page.getByTestId("quality-chip")).toHaveText(/^Suggestion quality \d+%$/);
    await expect(page.getByTestId("competitors-summary")).toHaveText(/^5 competitors · \d+ standout posts?$/);
    await expect(page.getByTestId("competitors-realness")).toHaveText(/^Realness avg \d+$/);
  });

  expect(errors, "konsol hatası").toEqual([]);
});

test("gizli hesap: boş kartlar (fallback), öneri yok, elle doldurulur", async ({ page }, info) => {
  const w = info.project.name;
  const errors = watch(page);
  await login(page, `profil-gizli-${w}-${Date.now()}@example.com`, { profileFlow: true });
  await page.locator("#profile-username").fill("gizli.hesap");
  await page.getByTestId("profile-start").click();
  await expect(page.getByTestId("fallback-note")).toBeVisible({ timeout: 60_000 });
  for (const f of ["product", "audience", "price", "channel", "goal"]) await expect(page.getByTestId(`tag-${f}`)).toHaveText("boş");
  await expect(page.getByTestId("no-candidates")).toBeVisible();
  await expect(page.getByTestId("quality-value")).toHaveText("Öneri kalitesi %17");
  await page.screenshot({ path: `${SHOTS}/profil-fallback-${w}.png`, fullPage: true });
  await expectNoHorizontalScroll(page);

  await page.getByTestId("change-audience").click();
  await page.locator("#f-audience").fill("Yeni anneler");
  await page.getByTestId("save-audience").click();
  await expect(page.getByTestId("value-audience")).toHaveText("Yeni anneler");
  await expect(page.getByTestId("tag-audience")).toHaveText("onaylı");
  expect(errors, "konsol hatası").toEqual([]);
});

test("Şimdilik geç: harita açılır, tekrar yönlenmez", async ({ page }, info) => {
  await login(page, `profil-gec-${info.project.name}-${Date.now()}@example.com`, { profileFlow: true });
  await page.getByTestId("profile-skip").click();
  await expect(page.getByTestId("account-menu")).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("account-menu")).toBeVisible();
  await expect(page.getByTestId("quality-chip")).toHaveCount(0); // profil yok: çip yok
});
