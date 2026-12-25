// Whoever opens another page while a record is being written stays there: the end of the writing
// never pulls the user back.
import { expect, test } from "@playwright/test";

import { button, menu, openRow, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("a page left while it was writing does not come back", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  await menu(page, "Siparişler");
  await openRow(page, /SIP2026000000007/);
  const open = button(page, "Üretim emri aç ve başlat");
  await open.waitFor();
  // Both presses in one breath: the answer comes once the other page is open.
  await open.evaluate((node) => {
    (node as HTMLElement).click();
    [...document.querySelectorAll<HTMLElement>("nav a")]
      .find(({ textContent }) => textContent.trim() === "Bugün")
      ?.click();
  });
  const today = page.getByRole("heading", { name: "Bugün" }).first();
  await expect(today).toBeVisible();
  await page.waitForTimeout(1_500);
  await expect(today).toBeVisible();
  // It was written all the same.
  await menu(page, "Üretim emirleri");
  await tab(page, /^Tümü/);
  await expect(page.getByRole("row", { name: /UE-0013/ })).toBeVisible();
  await app.close();
});

test("the goods receipt opens on its supplier, ready to type", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  await menu(page, "Stok");
  await tab(page, /^Mal kabuller/);
  await button(page, "Mal kabul").click();
  await expect(
    page.getByTestId("new-receipt").getByRole("combobox").first()
  ).toBeFocused();
  await app.close();
});
