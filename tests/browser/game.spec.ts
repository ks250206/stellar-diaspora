import { test, expect, type Page } from "@playwright/test";

async function advance(page: Page) {
  await page.getByRole("button", { name: "ターン終了", exact: true }).click();
  const confirm = page.getByRole("button", { name: "ターンを進める" });
  if (await confirm.isVisible()) await confirm.click();
}

test("project base, market, fusion, flight, receipt, policies, megastructures and offline resume", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await expect(page.getByRole("heading", { name: /文明指令室/ })).toBeVisible();
  await expect(page.getByText("文明総生産")).toBeVisible();
  await expect(page.getByText("推定総人口")).toBeVisible();

  // Open Megastructures modal and close it
  await page.getByRole("button", { name: "巨大構造物" }).click();
  await expect(page.getByRole("dialog", { name: "巨大構造物" })).toBeVisible();
  await page.getByRole("button", { name: "閉じる" }).click();

  // Set local policy on Sol via System Detail modal
  await page.getByRole("button", { name: "星系詳細" }).click();
  const detailDialog = page.getByRole("dialog", { name: "星系詳細" });
  await expect(detailDialog).toBeVisible();
  await detailDialog.getByRole("button", { name: "開拓", exact: true }).click();
  await detailDialog.getByRole("button", { name: /方針を適用/ }).click();
  await page.getByRole("button", { name: "閉じる" }).click();

  for (const k of ["基礎工業", "基礎科学", "基礎科学"])
    await page.locator(".game-card").filter({ hasText: k }).first().click();
  await page.getByRole("button", { name: "カード市場", exact: true }).click();
  await page.locator(".game-card").filter({ hasText: "核融合推進" }).click();
  await expect(page.getByText("購入 1 / 2")).toBeVisible();

  let launched = false;
  let received = false;
  for (let i = 0; i < 20; i++) {
    await advance(page);
    const discovery = page.getByRole("dialog", { name: "発見報告" });
    if (await discovery.isVisible()) {
      received = true;
      await discovery.locator(".choice").first().click();
      break;
    }
    const fusion = page
      .locator(".game-card")
      .filter({ has: page.getByRole("heading", { name: "核融合推進", exact: true }) });
    if (await fusion.count()) await fusion.click();
    const ship = page.locator(".game-card").filter({ hasText: "惑星間探査船" });
    if (!launched && (await ship.count())) {
      await ship.click();
      await page.locator(".target-box select").selectOption("1");
      const launch = page.getByRole("button", { name: "実行", exact: true });
      if (await launch.isEnabled()) {
        await launch.click();
        launched = true;
      } else {
        await page.getByRole("button", { name: "キャンセル" }).click();
      }
    }
  }
  expect(launched && received).toBeTruthy();

  const clock = await page.locator(".clock").innerText();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.locator(".clock").innerText()).toBe(clock);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".online")).toContainText("保存済み");
  expect(await page.locator(".clock").innerText()).toBe(clock);
  expect(errors).toEqual([]);
});

test("mobile fallback supports keyboard card use and system selection", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (type: string, ...args: unknown[]) {
        return type.includes("webgl") ? null : Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  await page.goto("./");
  await expect(page.locator(".map-caption")).toContainText("2D");
  await page.locator(".game-card").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".game-card")).toHaveCount(4);
  await page.getByRole("button", { name: "星系情報・文明状況" }).click();
  await expect(page.getByText("カルダシェフ指数")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
