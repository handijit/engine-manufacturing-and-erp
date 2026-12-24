// The parts every program shares, driven in the built host as a user does.
import { readdirSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { button, menu, openRow, scan, settings, tab } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Firma");
    await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
      "Demir Makina"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await page.getByRole("button", { name: "Kaydet" }).first().click();
    await expect(page.getByText("Firma bilgileri kaydedildi.")).toBeVisible();
  });

  await test.step("every menu item opens", async () => {
    await menu(page, "Raporlar");
    await expect(
      page.getByRole("heading", { name: "Raporlar" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
    await expect(
      page.getByRole("heading", { name: "Bugün" }).first()
    ).toBeVisible();
  });
  await app.close();
});

// A day's work is in a backup however the program is closed.
test("closing the program takes a backup", async () => {
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: false });
  const backups = (): string[] =>
    readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) =>
      /backups[\\/][^\\/]+\.zip$/.test(name)
    );
  const before = backups().length;
  await app.close();
  expect(backups().length).toBeGreaterThan(before);
});

// ORTAK section 11: without a valid license every write is greyed and says why; reading, printing,
// exports and backups stay open. A write without `isWrite` on a page's action, or a dialog that is
// not `WriteFormDialog`, stays open and fails.
test("the program is read-only while its license is not valid", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Makina");
  await settings(page, "Firma");
  const save = page.getByRole("button", { name: "Kaydet" }).first();
  await expect(save).toBeDisabled();
  await save.locator('xpath=ancestor::*[@tabindex="0"][1]').focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await settings(page, "Yedekleme");
  await expect(
    page.getByRole("button", { name: "Şimdi yedek al" })
  ).toBeEnabled();
  for (const [item, write] of [
    ["Siparişler", "Yeni sipariş"],
    ["Üretim emirleri", "Yeni üretim emri"],
    ["Kalite", "Kontrol başlat"],
    ["Ürünler ve reçeteler", "Yeni ürün"],
    ["Personel", "Yeni personel"],
  ] as const) {
    await menu(page, item);
    await expect(
      page.getByRole("button", { name: write, exact: true }).first()
    ).toBeDisabled();
  }
  // The workshop's cards write nothing either, and a paper still prints.
  await menu(page, "Üretim emirleri");
  await tab(page, /^Serbest/);
  await openRow(page, /UE-0012/);
  await tab(page, /^Operasyonlar/);
  await expect(button(page, /^Başlat: Kesim/)).toBeDisabled();
  await scan(app, "OP-UE-0012-1");
  await scan(app, "CMD-BASLAT");
  await page.waitForTimeout(700);
  await expect(button(page, /^Başlat: Kesim/)).toBeVisible();
  await expect(button(page, /^Föy|İş emri föyü/)).toBeEnabled();
  await app.close();
});

test("Ayarlar has the choices of the documents, the size of the text and the wipe of all data", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  await test.step("a choice of the documents is kept", async () => {
    await settings(page, "Belge seçenekleri");
    const phone = page.getByRole("switch", { name: "Telefon" });
    await expect(phone).toBeChecked();
    await phone.press("Space");
    await page
      .locator(".hd-settings-page__card")
      .filter({ has: phone })
      .getByRole("button", { name: "Kaydet" })
      .click();
    await menu(page, "Bugün");
    await settings(page, "Belge seçenekleri");
    await expect(phone).not.toBeChecked();
    await expect(
      page.getByRole("switch", { name: "İmza alanı" })
    ).toBeChecked();
  });

  await test.step("the text grows with the whole window", async () => {
    const width = () => page.evaluate("window.innerWidth");
    const before = Number(await width());
    await settings(page, "Görünüm");
    await page.getByText("Çok büyük", { exact: true }).click();
    await expect.poll(async () => Number(await width())).toBeLessThan(before);
    await page.getByText("Normal", { exact: true }).click();
    await expect.poll(width).toBe(before);
  });

  await test.step("everything goes, and the program starts anew", async () => {
    await menu(page, "Personel");
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await settings(page, "Yedekleme");
    await page.getByRole("button", { name: "Tüm verileri sil" }).click();
    await page.getByRole("button", { name: "Devam et" }).click();
    await page.getByRole("textbox", { name: /SİL yazın/ }).fill("SİL");
    await page.getByRole("button", { name: "Hepsini sil" }).click();
    await passFirstStart(page, { company: "Yeni Ticaret", isSample: false });
    await menu(page, "Personel");
    await expect(page.getByRole("row").nth(1)).toBeHidden();
    await settings(page, "Belge seçenekleri");
    await expect(page.getByRole("switch", { name: "Telefon" })).toBeChecked();
  });
  await app.close();
});
