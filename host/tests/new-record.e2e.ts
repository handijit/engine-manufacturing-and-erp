// Ctrl+N presses the button that opens a new record, also where its name does not begin with "Yeni".
import { expect, test } from "@playwright/test";

import { dialog, menu, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("Ctrl+N opens what a list's button opens", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  await menu(page, "Bakım");
  await tab(page, /^Arızalar/);
  await expect(
    page.getByRole("button", { name: "Arıza bildir" })
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+n");
  await expect(dialog(page)).toContainText("Arıza bildir");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await menu(page, "Siparişler");
  await tab(page, /^Sevkler/);
  await expect(page.getByRole("button", { name: "Sevk et" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+n");
  await expect(page.getByTestId("new-shipment")).toBeVisible();
  await app.close();
});
