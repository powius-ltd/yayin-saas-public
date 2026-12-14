import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE, adminClient, expectNoHorizontalScroll, login, seedFollowerSeries } from "./helpers";

const SHOTS = "docs/isler/13-rakip-v2/shots";

const add = async (p: Page, name: string) => {
  const empty = p.getByTestId("competitors-add");
  if (await empty.isVisible()) await empty.click();
  else await p.getByTestId("open-add").click();
  await p.locator("#competitor-username").fill(name);
  await p.getByTestId("competitor-submit").click();
  await expect(p.getByTestId("competitor-list")).toContainText(`@${name}`, { timeout: 30_000 });
};

test("rakip kutusu v2: rozetler, şüpheli gizli/aç, elle ekleme, öneri kartı, tavan, sahte hesap", async ({ page }, info) => {
  const w = info.project.name;
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  const admin = adminClient();
  const panel = page.getByTestId("competitors-panel");

  const email = `rakipv2-${w}-${Date.now()}@example.com`;
  await login(page, email);
  // Paralel koşuda başka testler de atolyenova ekler: yalnız bu kullanıcının çalışma alanına bak.
  const myWorkspace = async () => {
    const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const user = users.users.find((u) => u.email === email);
    const { data: m } = await admin.from("members").select("workspace_id").eq("user_id", user!.id).single();
    return m!.workspace_id as string;
  };

  await test.step("elle ekleme: atolyenova -> Gerçeklik rozeti, alt satır, kat çipi", async () => {
    await add(page, "atolyenova");
    await expect(page.getByTestId("realness-badge")).toHaveCount(1);
    await expect(page.getByTestId("realness-badge")).toContainText("Gerçeklik");
    await expect(page.getByTestId("realness-note")).toHaveText("Sayıların tutarlılığı, takipçi denetimi değil.");
    await expect(page.getByTestId("outlier-list")).toBeVisible();
    await expect(page.getByTestId("kat-chip").first()).toContainText("kat");
    await expect(page.getByTestId("post-realness").first()).toContainText("Gerçeklik");
    await expect(page.getByTestId("box-tabs")).toHaveCount(1); // İlham V1'de açık (27 Kas kararı); INSPIRATION_ENABLED=0 kapatır
    await panel.screenshot({ path: `${SHOTS}/rakip-rozet-${w}.png` });
  });

  await test.step("şüpheli gönderi varsayılan gizli, aç/kapat", async () => {
    const { data: comp } = await admin.from("competitors").select("id, workspace_id").eq("workspace_id", await myWorkspace()).eq("username", "atolyenova").order("created_at", { ascending: false }).limit(1).single();
    const { data: posts } = await admin.from("competitor_posts").select("id").eq("competitor_id", comp!.id).eq("is_outlier", true).order("rank_score", { ascending: false });
    expect(posts!.length).toBeGreaterThanOrEqual(1);
    await admin.from("competitor_posts").update({ realness: 20, flags: ["suspicious", "hidden", "low_conf"] }).eq("id", posts![0].id);
    if (posts!.length > 1) await admin.from("competitor_posts").update({ realness: 62, flags: ["early", "low_conf", "sales_signal"] }).eq("id", posts![1].id);
    await page.reload();
    await page.getByTestId("competitors-node").click();
    const toggle = page.getByTestId("hidden-toggle");
    await expect(toggle).toContainText("1 gizlenen gönderi");
    await expect(page.getByTestId("hidden-list")).toHaveCount(0);
    await toggle.click();
    await expect(page.getByTestId("hidden-list").getByTestId("flag-suspicious")).toHaveText("etkileşimi şüpheli");
    await expect(page.getByTestId("hidden-list").getByTestId("post-realness")).toContainText("20");
    if (posts!.length > 1) {
      await expect(page.getByTestId("flag-sales_signal")).toHaveText("satış çağrısı");
      await expect(page.getByTestId("flag-early")).toHaveText("erken");
      await expect(page.getByTestId("flag-low_conf").first()).toHaveText("düşük güven");
    }
    await page.getByTestId("competitors-panel").screenshot({ path: `${SHOTS}/rakip-gizli-${w}.png` });
    await toggle.click();
    await expect(page.getByTestId("hidden-list")).toHaveCount(0);
  });

  await test.step("sahte örüntülü hesap (sıçrama serisi): inandırıcı değil", async () => {
    await seedFollowerSeries("sisik.hesap", [5000, 5050, 5100, 11000]);
    await page.getByTestId("open-add").click();
    await page.locator("#competitor-username").fill("sisik.hesap");
    await page.getByTestId("competitor-submit").click();
    await expect(page.getByTestId("competitor-list")).toContainText("@sisik.hesap", { timeout: 30_000 });
    const row = page.getByTestId("competitor-list").locator("li", { hasText: "@sisik.hesap" });
    await expect(row.getByTestId("realness-badge")).toHaveAttribute("data-band", "bad");
    await expect(row.getByTestId("realness-badge")).toContainText("inandırıcı değil");
  });

  await test.step("öneri kartı ve tavan metni", async () => {
    const ws = await myWorkspace();
    await admin.from("competitor_candidates").insert({ workspace_id: ws, username: "oneri.hesap", score: 0.8, grp: "similar", reasons: [{ key: "keywords", value: 0.3 }, { key: "size", value: 0.2 }] });
    const month = new Date().toISOString().slice(0, 8) + "01";
    await admin.from("usage_monthly").upsert({ workspace_id: ws, month, apify_usd: 1.5, estimated: true });
    await page.reload();
    // Hidrasyondan önceki tıklama panel açmaz (yükte yarış): açılana dek tekrar dene.
    await expect(async () => {
      await page.getByTestId("competitors-node").click();
      await expect(page.getByTestId("suggestion-card")).toContainText("1 yeni rakip önerisi var", { timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByTestId("suggestion-card").getByRole("link")).toHaveAttribute("href", "/baslangic");
    await expect(page.getByTestId("budget-text")).toContainText("veri hakkı doldu");
    await panel.screenshot({ path: `${SHOTS}/rakip-oneri-tavan-${w}.png` });
    await page.keyboard.press("Escape");
    await expectNoHorizontalScroll(page);
  });

  await test.step("İngilizce", async () => {
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: E2E_BASE }]);
    await page.reload();
    await page.getByTestId("competitors-node").click();
    await expect(page.getByTestId("realness-note").first()).toHaveText("Consistency of the numbers, not a follower audit.");
    await expect(page.getByTestId("budget-text")).toContainText("data allowance is used up");
    await expect(page.getByTestId("suggestion-card")).toContainText("1 new competitor suggestions");
  });

  expect(errors, "konsol hatası").toEqual([]);
});
