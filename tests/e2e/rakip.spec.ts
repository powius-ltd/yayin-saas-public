import { expect, test, type Page } from "@playwright/test";
import { E2E_ENV } from "../../playwright.config";
import { adminClient, E2E_BASE, login } from "./helpers";

const SHOTS = "docs/isler/10-rakip-kutusu/shots";

const form = (p: Page) => p.getByTestId("competitor-form");
const openAdd = async (p: Page) => {
  const empty = p.getByTestId("competitors-add");
  if (await empty.isVisible()) await empty.click();
  else await p.getByTestId("open-add").click();
  await expect(form(p)).toBeVisible();
};
const submit = async (p: Page, value: string) => {
  await p.locator("#competitor-username").fill(value);
  await p.getByTestId("competitor-submit").click();
};
const addOk = async (p: Page, value: string, name: string) => {
  await openAdd(p);
  await submit(p, value);
  await expect(p.getByTestId("competitor-list")).toContainText(`@${name}`);
};

// Bu testin kullanıcısının çalışma alanı; test sonunda kullanıcı + alan temizlenir (tekrar koşulabilir).
async function workspaceOf(email: string) {
  const admin = adminClient();
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const user = users.users.find((u) => u.email === email);
  if (!user) throw new Error("kullanıcı yok");
  const { data: m } = await admin.from("members").select("workspace_id").eq("user_id", user.id).single();
  return m!.workspace_id as string;
}
async function cleanup(email: string) {
  const admin = adminClient();
  const ws = await workspaceOf(email).catch(() => null);
  if (ws) {
    await admin.from("runs").delete().eq("workspace_id", ws);
    await admin.from("competitors").delete().eq("workspace_id", ws);
    await admin.from("workspaces").delete().eq("id", ws);
  }
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const u = users.users.find((x) => x.email === email);
  if (u) await admin.auth.admin.deleteUser(u.id);
}

test("rakip kutusu: ekle, çek, kaldır, tekrar, sınır, kilit", async ({ page }, info) => {
  test.setTimeout(180_000); // uzun senaryo: sahte kaynak gecikmeleri + 5 ekleme
  const w = info.project.name; // "1440" | "412"
  const email = `rakip-${w}-${Date.now()}@example.com`;
  test.info().annotations.push({ type: "email", description: email });
  const panel = page.getByTestId("competitors-panel");
  const summary = page.getByTestId("competitors-summary");

  await test.step("giriş ve boş kutu", async () => {
    await login(page, email);
    await expect(page.getByTestId("competitors-add")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/harita-${w}.png` });
  });

  await test.step("geçersiz girdi: istemcide yakalanır", async () => {
    await openAdd(page);
    await submit(page, "iki kelime");
    await expect(page.getByTestId("competitor-error")).toContainText("Geçerli bir kullanıcı adı");
  });

  await test.step("gizli hesap: bekleme durumu, hata, listeye girmez", async () => {
    const btn = page.getByTestId("competitor-submit");
    await page.locator("#competitor-username").fill("gizli.hesap");
    await btn.click();
    await expect(btn).toHaveText("Çekiliyor…");
    await expect(btn).toBeDisabled();
    await expect(page.locator("#competitor-username")).toBeDisabled();
    await expect(page.getByTestId("competitor-error")).toContainText("bulunamadı ya da gizli");
    await expect(btn).toHaveText("Ekle");
    await panel.screenshot({ path: `${SHOTS}/hata-${w}.png` });
    await expect(page.getByTestId("competitor-list")).toHaveCount(0);
  });

  await test.step("URL ile ekle, kutu özeti, panel", async () => {
    await submit(page, "https://www.instagram.com/atolyenova/?hl=tr");
    await expect(page.getByTestId("competitor-list")).toContainText("@atolyenova");
    await expect(page.getByTestId("outlier-list")).toBeVisible();
    await panel.screenshot({ path: `${SHOTS}/panel-${w}.png` });
    await page.keyboard.press("Escape");
    await expect(summary).toHaveText(/^1 rakip · [1-9]\d* öne çıkan gönderi$/);
    await page.screenshot({ path: `${SHOTS}/harita-dolu-${w}.png` });
  });

  await test.step("şimdi çek: düğme kilitli, bitince son çekim güncel", async () => {
    await page.getByTestId("competitors-node").click();
    const fetchBtn = page.getByTestId("fetch-now");
    await fetchBtn.click();
    await expect(fetchBtn).toHaveText("Çekiliyor…");
    await expect(fetchBtn).toBeDisabled();
    await expect(page.getByTestId("remove")).toBeDisabled();
    await expect(fetchBtn).toHaveText("Şimdi çek");
    await expect(fetchBtn).toBeEnabled();
    await expect(page.getByTestId("list-error")).toHaveCount(0);
  });

  await test.step("kaldır: kutu boşa döner", async () => {
    await page.getByTestId("remove").click();
    await expect(form(page)).toBeVisible(); // son rakip gidince panel ekleme formunu gösterir
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("competitors-add")).toBeVisible();
  });

  await test.step("aynı rakip iki kez: zaten ekli", async () => {
    await addOk(page, "atolyenova", "atolyenova");
    await openAdd(page);
    await submit(page, "@AtolyeNova");
    await expect(page.getByTestId("competitor-error")).toContainText("zaten ekli");
    await expect(page.getByTestId("competitor-submit")).toBeEnabled();
  });

  await test.step("5 rakibe tamamla, 6.sı sınırı bildirir", async () => {
    await page.getByRole("button", { name: "Geri" }).click();
    for (const n of ["mutfakdefteri", "kisisel.deniz", `ornek.${w}`, "ornek.iki"]) await addOk(page, n, n);
    await expect(page.getByTestId("competitor-list").locator("li")).toHaveCount(5);
    await openAdd(page);
    await submit(page, "ornek.uc");
    await expect(page.getByTestId("competitor-error")).toContainText("En çok 5 rakip");
    await page.keyboard.press("Escape");
    await expect(summary).toHaveText(/^5 rakip · \d+ öne çıkan gönderi$/);
  });

  await test.step("aynı rakip aynı anda iki kez çekilmez (kilit), süre kaydedilir", async () => {
    const admin = adminClient();
    // Her proje kendi adıyla ekledi (ornek.<görünüm>); iki proje birbirinin satırına dokunmaz.
    // Önceki koşulardan kalan aynı adlı satırlar .single()'ı bozuyordu: yalnız bu testin kendi çalışma alanına bak.
    const { data: target } = await admin.from("competitors").select("id").eq("workspace_id", await workspaceOf(email)).eq("username", `ornek.${w}`).single();
    if (!target) throw new Error("rakip bulunamadı");
    const before = await admin.from("runs").select("id", { count: "exact", head: true }).eq("target_id", target.id);
    // run-due en eski vadeyi önce alır (BATCH=20). Yerel DB'de önceki koşulardan kalan vadesi geçmiş satırlar
    // "şimdi − 1 dk"yı 20'nin dışına itiyordu: kendi rakibimizi en eski vadeye çekeriz (ürün sırası aynı kalır).
    await admin.from("competitors").update({ next_run_at: new Date(0).toISOString() }).eq("id", target.id);

    const call = () =>
      fetch(`${E2E_BASE}/api/cron/run-due`, { method: "POST", headers: { Authorization: `Bearer ${E2E_ENV.CRON_SECRET}` } }).then((r) => r.json());
    const res = await Promise.all([call(), call()]);
    expect(res.reduce((s, r) => s + r.skipped, 0)).toBeGreaterThanOrEqual(1);

    const { data: runs, count } = await admin.from("runs").select("duration_ms, status", { count: "exact" }).eq("target_id", target.id);
    expect(count).toBe((before.count ?? 0) + 1); // iki çağrıdan yalnız biri çekti
    expect(runs!.every((r) => r.status === "ok" && r.duration_ms != null && r.duration_ms >= 0)).toBe(true);
    const { data: after } = await admin.from("competitors").select("status, locked_at").eq("id", target.id).single();
    expect(after).toEqual({ status: "ok", locked_at: null });

    expect((await fetch(`${E2E_BASE}/api/cron/run-due`, { method: "POST" })).status).toBe(401);
  });

  await test.step("İngilizce metinler", async () => {
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: E2E_BASE }]);
    await page.reload();
    await expect(summary).toHaveText(/^5 competitors · \d+ standout posts?$/);
    await summary.click();
    await expect(page.getByTestId("fetch-now").first()).toHaveText("Fetch now");
  });

  await cleanup(email).catch(() => {}); // başarısızlıkta temizlenmez: satırlar incelemeye kalır
});
