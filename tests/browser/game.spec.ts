import { test, expect } from "@playwright/test";

test("2.0 ship builder, observe, hold, launch, event-driven advance, outcome planting and offline resume", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await expect(page.getByRole("heading", { name: /文明指令室/ })).toBeVisible();
  await expect(page.getByText("注目の近傍3星系")).toBeVisible();
  await expect(page.getByText("ディアスポラ")).toBeVisible();

  // Open Megastructures modal (tag-based recipes) and close it
  await page.getByRole("button", { name: "巨大構造物" }).click();
  await expect(page.getByRole("dialog", { name: "巨大構造物" })).toBeVisible();
  await expect(page.getByText("ダイソンスウォーム").first()).toBeVisible();
  await page.getByRole("button", { name: "閉じる" }).click();

  // Switch destination explicitly via the featured targets bar
  await page.locator(".featured-card").nth(1).click();
  await expect(page.locator(".featured-card").nth(1)).toHaveClass(/active/);

  // Observe the selected star with a scan-capable hand card and assert scan level increases
  const scanStat = page.locator(".inspect .stat", { hasText: "観測精度" });
  await expect(scanStat).toContainText("Lv 0 / 2");
  const enabledObs = page.locator(".card-foot-actions button:not(:disabled)", { hasText: "観測" });
  if ((await enabledObs.count()) > 0) {
    await enabledObs.first().click();
    await expect(scanStat).not.toContainText("Lv 0 / 2");
  }

  // Assemble an expedition with up to 3 remaining cards
  const cardButtons = page.locator(".card-select-area");
  const count = Math.min(3, await cardButtons.count());
  for (let i = 0; i < count; i++) {
    await cardButtons.nth(i).click();
  }
  await expect(page.locator(".slot-pill")).toContainText(`${count} / 3`);

  // Hold one remaining hand card if present
  const remainingHold = page.locator(".card-foot-actions button:not(:disabled)", {
    hasText: "保持",
  });
  if ((await remainingHold.count()) > count) {
    await remainingHold.nth(count).click();
    await expect(page.locator(".game-card.held")).toHaveCount(1);
  }

  // Launch the expedition
  await page.getByRole("button", { name: "遠征船を発射" }).click();

  // Advance event-driven time until the report modal opens
  let received = false;
  for (let i = 0; i < 8; i++) {
    const outcomeDialog = page.getByRole("dialog", { name: "探査報告" });
    if (await outcomeDialog.isVisible()) {
      received = true;
      const firstReward = outcomeDialog.locator(".reward-list [role='radio']").first();
      await firstReward.click();
      await expect(firstReward).toHaveAttribute("aria-checked", "true");

      // Plant a card if available on success
      const plantRadios = outcomeDialog.locator(".plant-list [role='radio']:not(:disabled)");
      if ((await plantRadios.count()) > 1) {
        await plantRadios.nth(1).click();
        await expect(plantRadios.nth(1)).toHaveAttribute("aria-checked", "true");
      }
      await outcomeDialog.getByRole("button", { name: "報告を確定" }).click();
      break;
    }
    const advanceBtn = page.getByRole("button", { name: /時間を進める|探査報告/ });
    await advanceBtn.click();
  }
  expect(received).toBe(true);

  const clock = await page.locator(".clock").innerText();
  const zones = await page.locator(".zone-totals").innerText();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.locator(".clock").innerText()).toBe(clock);
  await expect.poll(() => page.locator(".zone-totals").innerText()).toBe(zones);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".online")).toContainText("保存済み");
  expect(await page.locator(".clock").innerText()).toBe(clock);
  expect(await page.locator(".zone-totals").innerText()).toBe(zones);
  expect(errors).toEqual([]);
});

test("mobile 2D fallback supports keyboard navigation, card assembly, and zero overflow at 320px and 375px", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (type: string, ...args: unknown[]) {
        return type.includes("webgl") ? null : Reflect.apply(original, this, [type, ...args]);
      },
    });
  });

  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto("./");
    await expect(page.locator(".map-caption")).toContainText("2D");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }

  // Keyboard star selection on the map opens details and changes the inspected star
  const beforeStar = await page.locator(".inspect h2").innerText();
  await page.locator(".map").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".inspect h2")).not.toHaveText(beforeStar);
  await expect(page.getByText("カルダシェフ指数")).toBeVisible();

  // Mobile details toggle hides and re-shows status
  await page.getByRole("button", { name: "星系情報・文明状況" }).click();
  await expect(page.getByText("カルダシェフ指数")).toBeHidden();
  await page.getByRole("button", { name: "星系情報・文明状況" }).click();
  await expect(page.getByText("カルダシェフ指数")).toBeVisible();

  // Keyboard card assembly
  await page.locator(".card-select-area").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".slot-pill")).toContainText("1 / 3");
});
