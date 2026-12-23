// A reader is a fast hand: every key within a few milliseconds, then Enter. The workshop's cards
// read one after the other write one record, whatever screen is open, and the reader's own Enter
// never saves a form.
import { expect, test } from "@playwright/test";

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
    await button(page, "Kaydetmeden kapat").click();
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
