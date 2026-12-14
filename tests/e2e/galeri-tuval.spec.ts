import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { login } from "./helpers";

// Galeri üreticisi: madde başına görüntü + geçti/kaldı -> docs/isler/15-arayuz-v2/galeri/. HTML: build-galeri.mjs.
const DIR = "docs/isler/15-arayuz-v2/galeri";
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" fill="#ccc"/></svg>`;
type Rec = { id: string; title: string; ok: boolean; detail: string; shot: string };

const zoomOf = (p: Page) => p.evaluate(() => Number(/scale\(([\d.]+)\)/.exec(document.querySelector<HTMLElement>(".react-flow__viewport")!.style.transform)?.[1] ?? 0));
const inside = async (inner: Locator, outer: Locator) => {
  const a = (await inner.boundingBox())!, b = (await outer.boundingBox())!;
  return a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;
};

test("galeri: tuval + rakip v2 + profil", async ({ page }, info) => {
  const w = info.project.name;
  mkdirSync(DIR, { recursive: true });
  const recs: Rec[] = [];
  const errors: string[] = [];
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && !/Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("https://cdn.example.test/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: SVG }));

  const item = async (id: string, title: string, fn: () => Promise<string | void>) => {
    const shot = `${id}-${w}.png`;
    let ok = true, detail = "";
    try { detail = (await fn()) ?? ""; } catch (e) { ok = false; detail = String((e as Error).message).replace(/\u001b\[\d+m/g, "").split("\n").filter(Boolean).slice(0, 4).join(" | "); }
    await page.screenshot({ path: `${DIR}/${shot}` }).catch(() => {});
    recs.push({ id, title, ok, detail, shot });
  };
  const tuval = page.getByTestId("tuval");

  await login(page, `galeri-${w}-${Date.now()}@example.com`);

  await item("g01-bos", "Boş harita: ilk görünümde Rakipler kutusu kırpık değil, ilk zoom okunur", async () => {
    await expect(tuval).toBeVisible();
    await page.waitForTimeout(800);
    expect(await inside(page.getByTestId("flow-node-competitors"), tuval), "Rakipler kutusu tuval içinde").toBe(true);
    if (w === "1440") expect(await inside(page.getByTestId("flow-node-sales"), tuval), "Satış kutusu tuval içinde").toBe(true);
    const z = await zoomOf(page);
    expect(z, `zoom ${z}`).toBeGreaterThanOrEqual(w === "1440" ? 0.9 : 0.95);
    await expect(page.locator(".focus")).toContainText("bağla");
    return `zoom ${z.toFixed(2)}`;
  });

  await item("g02-hesap-menu", "Hesap menüsü: hedefler ≥44 px, ham çalışma alanı adı üstte yok", async () => {
    const btn = page.getByTestId("account-menu");
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await btn.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await expect(page.locator(".topbar").getByTestId("workspace-name")).toBeHidden();
    await btn.click();
    for (const l of [page.getByRole("button", { name: "TR", exact: true }), page.getByRole("button", { name: "EN", exact: true }), page.getByRole("button", { name: "Çıkış", exact: true })]) {
      const b = (await l.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.width).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByTestId("workspace-name")).toBeVisible();
    await page.screenshot({ path: `${DIR}/g02-hesap-menu-${w}.png` });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Çıkış", exact: true })).toBeHidden();
  });

  await item("g03-rakip-panel", "Rakip v2 paneli: ekle -> panel açık kalır, Gerçeklik rozeti, kat çipi; kutuda özet", async () => {
    await page.getByTestId("competitors-add").click();
    await page.locator("#competitor-username").fill("atolyenova");
    await page.getByTestId("competitor-submit").click();
    await expect(page.getByTestId("competitor-list")).toContainText("@atolyenova", { timeout: 30_000 });
    await expect(page.getByTestId("outlier-list"), "panel durum değişince kapanmaz").toBeVisible();
    await expect(page.getByTestId("realness-badge")).toContainText("Gerçeklik");
    await expect(page.getByTestId("kat-chip").first()).toContainText("kat");
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("competitors-summary")).toHaveText(/^1 rakip · [1-9]\d* öne çıkan gönderi$/);
    await expect(page.getByTestId("competitors-realness")).toBeVisible();
    await page.getByTestId("competitors-node").click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${DIR}/g03-rakip-panel-${w}.png` });
    await page.keyboard.press("Escape");
  });

  await item("g03b-ilham", "İlham sekmesi: panelde Rakiplerim | İlham görünür, İlham seçilince içerik değişir", async () => {
    await page.getByTestId("competitors-node").click();
    const tabs = page.getByTestId("box-tabs");
    await expect(tabs).toBeVisible();
    await expect(tabs.getByRole("tab")).toHaveText(["Rakiplerim", "İlham"]);
    await tabs.getByRole("tab", { name: "İlham" }).click();
    await expect(page.getByTestId("inspiration-empty")).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${DIR}/g03b-ilham-${w}.png` });
    await tabs.getByRole("tab", { name: "Rakiplerim" }).click();
    await expect(page.getByTestId("competitor-list")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  await item("g04-icerik-bagli", "İçerik bağlı: bant 'bağla' demez, alttaki ipucu kalkar, oran oku dolu", async () => {
    await page.getByTestId("content-connect").click();
    await expect(page.getByTestId("content-node")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await expect(page.locator(".focus")).toContainText("Instagram bağlı");
    await expect(page.locator(".focus")).not.toContainText("hesabını bağla");
    await expect(page.locator(".hint")).toHaveCount(0);
    await expect(page.getByTestId("flow-node-content")).toHaveAttribute("data-state", "success");
  });

  await item("g05-pan", "Pan sonrası: görünüm kaydı, yatay sayfa kaydırması yok", async () => {
    if (w === "412") await page.getByTestId("touch-pan").click();
    const box = (await page.locator(".react-flow__pane").boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const before = await page.locator(".react-flow__viewport").getAttribute("style");
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 60, y - 90, { steps: 8 }); await page.mouse.up();
    expect(await page.locator(".react-flow__viewport").getAttribute("style")).not.toBe(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  await page.goto("/?demo=1");
  await expect(page.getByTestId("flow-node-content")).toHaveAttribute("data-state", "loading");
  await page.waitForTimeout(600);

  await item("g06-halka", "Çalışan düğüm: dönen halka görünür (kalın, token renk, animasyonlu)", async () => {
    const r = await page.locator(".status-ring[data-status=loading] .status-ring-edge").first().evaluate((el) => {
      const b = getComputedStyle(el, "::before");
      const bx = el.getBoundingClientRect(), inner = el.parentElement!.querySelector(".status-ring-body")!.getBoundingClientRect();
      return { anim: b.animationName, ring: Math.round(inner.left - bx.left) };
    });
    expect(r.anim).toBe("ring-spin");
    expect(r.ring).toBeGreaterThanOrEqual(3);
    const n = page.getByTestId("flow-node-content");
    const b = (await n.boundingBox())!;
    await page.screenshot({ path: `${DIR}/g06-halka-yakin-${w}.png`, clip: { x: b.x - 14, y: b.y - 20, width: b.width + 28, height: b.height + 40 } });
    return `halka ${r.ring}px, ${r.anim}`;
  });

  await item("g07-darbogaz", "Darboğaz oku: oran etiketi ≥12 px, sans, '%0,3 / darboğaz' düzgün", async () => {
    const lab = page.locator('.edge-label[data-state="bottleneck"]');
    await expect(lab).toBeVisible();
    const s = await lab.evaluate((el) => { const c = getComputedStyle(el); return { fs: parseFloat(c.fontSize), ff: c.fontFamily, t: (el as HTMLElement).innerText }; });
    const scale = await zoomOf(page);
    expect(s.fs).toBeGreaterThanOrEqual(12);
    expect(s.fs * scale, `etkin boy ${(s.fs * scale).toFixed(1)}`).toBeGreaterThanOrEqual(w === "412" ? 12 : 12);
    expect(s.ff).not.toMatch(/mono|Menlo|Consolas/i);
    expect(s.t).toMatch(/%\d/);
    expect(s.t).toMatch(/darboğaz/);
    const lb = (await lab.boundingBox())!;
    await page.screenshot({ path: `${DIR}/g07-etiket-yakin-${w}.png`, clip: { x: lb.x - 40, y: lb.y - 20, width: lb.width + 80, height: lb.height + 40 } });
    return `${s.fs}px x zoom ${scale.toFixed(2)}`;
  });

  await item("g08-reduced", "Reduced-motion: halka durağan ama görünür", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const r = await page.locator(".status-ring[data-status=loading] .status-ring-edge").first().evaluate((el) => {
      const b = getComputedStyle(el, "::before"); return { anim: b.animationName, bg: b.backgroundImage };
    });
    expect(r.anim).toBe("none");
    expect(r.bg).toContain("conic-gradient");
    await page.emulateMedia({ reducedMotion: "no-preference" });
  });

  if (w === "412") {
    await item("g09-mobil-kaydirma", "Mobil: tek parmak sayfayı kaydırır, 'Tuvali gez' tuvali parmağa verir", async () => {
      await page.goto("/");
      await page.getByTestId("touch-pan").waitFor(); // hidrasyon bitti (düğme yalnız bağlanınca çizilir)
      const pane = page.locator(".react-flow__pane");
      await expect(pane).toHaveCSS("touch-action", "pan-y");
      await page.getByTestId("touch-pan").click();
      await expect(pane).toHaveCSS("touch-action", "none");
      await page.getByTestId("touch-pan").click();
      // Tek parmak sayfayı kaydırır (pan-y); sayfa bu içerikle 915 px'e sığabilir, kaydırılabilirse gerçekten kayar.
      const scrollable = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight);
      if (scrollable) {
        await page.evaluate(() => window.scrollTo(0, 200));
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      }
      return scrollable ? "sayfa kaydırıldı" : "sayfa ekrana sığıyor; pan-y doğrulandı";
    });
  }

  await item("g10-baslangic", "Başlangıç/profil sayfası açılır, yatay kayma yok", async () => {
    await page.goto("/baslangic");
    await expect(page.getByTestId("profile-flow")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  await item("g11-konsol", "Konsol/hidrasyon: React uyarısı ya da hata yok (dev 'Issues' rozeti)", async () => {
    expect(errors).toEqual([]);
  });

  writeFileSync(`${DIR}/results-${w}.json`, JSON.stringify(recs, null, 2));
  expect(recs.filter((r) => !r.ok).map((r) => `${r.id}: ${r.detail}`)).toEqual([]);
});
