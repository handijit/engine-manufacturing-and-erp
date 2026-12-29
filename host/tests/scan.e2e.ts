// A reader is a fast hand: every key within a few milliseconds, then Enter. The workshop's cards
// read one after the other write one record, whatever screen is open, and the reader's own Enter
// never saves a form.
import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";

import { button, dialog, field, menu, said, scan, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("codes read in a burst write the workshop's records and open their pages", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const read = async (...codes: readonly string[]): Promise<void> => {
    for (const code of codes) await scan(app, code);
  };

  await test.step("a föy's code opens its order", async () => {
    await read("UE-0012");
    await expect(
      page.getByRole("heading", { name: /UE-0012/ }).first()
    ).toBeVisible();
    await tab(page, /^Operasyonlar/);
  });

  await test.step("the cards of a job, without waiting in between", async () => {
    await read("OP-UE-0012-1", "CMD-BASLAT");
    await said(page, /Başladı · /);
    await read("OP-UE-0012-1", "CMD-SAGLAM", "NUM-1", "NUM-0", "NUM-ONAY");
    await said(page, /Sağlam 10 · /);
    // The open page reads itself again.
    await expect(button(page, /^Kayıt gir: Kesim/)).toBeVisible();
    await read("OP-UE-0012-1", "CMD-BITIR");
    await said(page, /Bitti · /);
  });

  await test.step("a card that says nothing on its own, and a code nobody has", async () => {
    await read("CMD-IPTAL", "CMD-BASLAT");
    await said(page, "Okutma bırakıldı.");
    await said(page, "Önce föydeki operasyon barkodunu okutun.");
    await read("BILINMEZ-1");
    await said(page, "BILINMEZ-1 kayıtlı değil.");
  });

  await test.step("a code read into a field of a form is its text; it saves nothing", async () => {
    await menu(page, "Personel");
    await button(page, "Yeni personel").click();
    const name = field(dialog(page), /^Ad/);
    await name.click();
    await read("L-0030");
    await page.waitForTimeout(700);
    await expect(dialog(page)).toBeVisible();
    await expect(name).toHaveValue("L-0030");
    await page.keyboard.press("Escape");
    await button(page, "Sil ve kapat").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("a lot that waits for its control opens the control, another its page", async () => {
    await read("L-0041");
    await expect(page.getByRole("grid", { name: "Ölçümler" })).toBeVisible();
    await read("L-0030");
    await expect(
      page.getByRole("heading", { name: /L-0030/ }).first()
    ).toBeVisible();
  });
  await app.close();
});

test("a code read while a choice has the keyboard is worked, and the choice stays", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const valueOf = (box: Locator): Promise<string> =>
    box.evaluate((node) =>
      node instanceof HTMLInputElement ? node.value : (node.textContent ?? "")
    );

  await test.step("on a screen that reads codes itself", async () => {
    await menu(page, "Siparişler");
    await tab(page, /^Sevkler/);
    await button(page, "Sevk et").click();
    const screen = page.getByTestId("new-shipment");
    const firm = screen.getByRole("combobox").first();
    await firm.click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await firm.focus();
    const before = await valueOf(firm);
    expect(before).not.toBe("");
    await scan(app, "L-0030");
    await said(page, /^L-0030 · .* eklendi\.$/);
    expect(await valueOf(firm)).toBe(before);
    // Two at once, and one while the choice's list hangs open.
    const row = (lot: string): Locator =>
      screen.getByRole("row", { name: new RegExp(lot) });
    await scan(app, "L-0029");
    await scan(app, "L-0026");
    await said(page, /^L-0026 · .* eklendi\.$/);
    await expect(row("L-0029")).toHaveCount(1);
    await expect(row("L-0026")).toHaveCount(1);
    expect(await valueOf(firm)).toBe(before);
    await firm.press("ArrowDown");
    await expect(page.getByRole("listbox")).toBeVisible();
    await scan(app, "L-0027");
    await said(page, /^L-0027 · .* eklendi\.$/);
    await expect(row("L-0027")).toHaveCount(1);
    expect(await valueOf(firm)).toBe(before);
    // What is written is the firm the box says.
    await button(screen, "Sevk et").click();
    await page.getByTestId("shipment").waitFor();
    await expect(page.getByTestId("shipment")).toContainText(before);
  });

  await test.step("in a window over such a screen the code is the window's", async () => {
    await menu(page, "Stok");
    await tab(page, /^Koliler/);
    await page
      .getByRole("row", { name: /Açık/ })
      .first()
      .locator("[data-ui-record-link]")
      .first()
      .click();
    await page.getByTestId("scan-box").waitFor();
    await button(page, "Ürün ekle").click();
    const lot = dialog(page).getByRole("combobox", { name: /^Lot/ });
    await lot.focus();
    await scan(app, "L-0025");
    await expect(lot).toHaveValue(/L-0025/);
    // Taken once the answer to it is there: the list closes.
    await expect(lot).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Tab");
    await expect(lot).toHaveValue(/L-0025/);
    await expect(lot).not.toHaveAttribute("data-ui-unreadable");
    await expect(page.getByText(/L-0025 eklendi/)).toHaveCount(0);
    await button(dialog(page), "Vazgeç").click();
    await button(page, "Sil ve kapat").click();
  });

  await test.step("on a screen that reads none, from a filter", async () => {
    await menu(page, "Raporlar");
    await page
      .getByText("Düzeltici faaliyetler")
      .filter({ visible: true })
      .first()
      .click();
    await page
      .locator(".hd-app-shell__content:visible")
      .getByRole("combobox")
      .first()
      .focus();
    await scan(app, "UE-0012");
    await expect(
      page.getByRole("heading", { name: /UE-0012/ }).first()
    ).toBeVisible();
  });
  await app.close();
});
