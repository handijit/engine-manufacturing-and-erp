// The main tasks within their budget of clicks (program-docs ux/manufacturing-and-erp.md section
// 3), done as a user does them: from the menu, on the sample, each going on from the one before.
// A code that is read counts as a click; what is typed or chosen by the keyboard does not.
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import {
  button,
  choose,
  dialog,
  field,
  find,
  menu,
  openRow,
  said,
  scan,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Shop = {
  readonly page: Page;
  readonly read: (code: string) => Promise<void>;
};
type Task = {
  readonly id: string;
  readonly budget: number;
  readonly run: (shop: Shop) => Promise<void>;
};

const picker = (page: Page, name: string) =>
  dialog(page).getByRole("combobox", { name });
/** The preview a paper opens in, closed as the user does; not a click of the task. */
const closePreview = async (page: Page): Promise<void> => {
  await page.getByRole("dialog").first().waitFor();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
/** The number of the order the first task makes; the next ones go on with it. */
const MADE = "UE-0013";
/** Released in the sample, its material drawn, its cutting waiting. */
const CUPBOARD = "UE-0012";

const TASKS: readonly Task[] = [
  {
    id: "G1",
    budget: 7,
    run: async ({ page }) => {
      await menu(page, "Siparişler");
      await openRow(page, /SIP2026000000007/);
      await button(page, "Üretim emri aç").click();
      await said(page, new RegExp(MADE));
      await button(page, "Serbest bırak").click();
      const reason = field(page, "Eksikle bırakma gerekçesi");
      await button(page, "İleri").waitFor();
      if ((await reason.count()) > 0) await reason.fill("Malzeme yolda");
      await button(page, "İleri").click();
      await button(page, "Serbest bırak").click();
      await said(page, `${MADE} serbest bırakıldı.`);
      await closePreview(page);
    },
  },
  {
    // From the föy to the screen: with the cards alone it is eleven readings.
    id: "G2",
    budget: 9,
    run: async ({ page, read }) => {
      await read(CUPBOARD);
      await tab(page, /^Operasyonlar/);
      await button(page, /^Başlat: Kesim/).click();
      const write = async (fill: () => Promise<void>): Promise<void> => {
        await button(page, /^Kayıt gir: Kesim/).click();
        await fill();
        await button(dialog(page), "Kaydet").click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      };
      await write(() => field(dialog(page), "Adet").fill("8"));
      await write(async () => {
        await choose(picker(page, "Ne oldu"), "Fire");
        await field(dialog(page), "Adet").fill("2");
        await find(picker(page, "Fire nedeni"), "Ölçü hatası");
      });
      await write(() => choose(picker(page, "Ne oldu"), "Bitti"));
      await expect(
        page.getByRole("row", { name: /Kesim.*8 adet.*2 adet.*Bitti/ })
      ).toBeVisible();
    },
  },
  {
    id: "G3",
    budget: 8,
    run: async ({ page }) => {
      await menu(page, "Satın alma");
      await page
        .getByRole("row", { name: /Köşe bağlantısı/ })
        .getByRole("checkbox")
        .click();
      await button(page, "Sipariş oluştur").click();
      await button(dialog(page), "Sipariş oluştur").click();
      await page.getByTestId("purchase-order").waitFor();
      await button(page, "Mal kabul").click();
      await field(page, /irsaliye/).fill("IRS-77");
      await button(page, "İleri").click();
      await button(page, "Kabul et").click();
      await page.getByTestId("receipt").waitFor();
      await said(page, "IRS-77");
    },
  },
  {
    id: "G4",
    budget: 5,
    run: async ({ page, read }) => {
      await read(MADE);
      await button(page, "Malzeme çek").click();
      await page.getByTestId("scan-box").waitFor();
      await read("L-0015");
      await said(page, /L-0015 .* eklendi/);
      await button(dialog(page), "Malzemeyi çek").click();
      await said(page, "Malzeme çekildi.");
    },
  },
  {
    id: "G5",
    budget: 8,
    run: async ({ page, read }) => {
      await menu(page, "Stok");
      await tab(page, /^Koliler/);
      await button(page, "Yeni koli").click();
      await page.getByTestId("scan-box").waitFor();
      await read("L-0021");
      await said(page, /L-0021 eklendi/);
      await button(page, "Kapat").click();
      await button(page, "Sevk et").click();
      await button(page, "İleri").click();
      await find(page.getByRole("combobox", { name: "Müşteri" }), "Kafe Çınar");
      await button(page, "Sevk et").click();
      await page.getByTestId("shipment").waitFor();
    },
  },
  {
    id: "G6",
    budget: 5,
    run: async ({ page, read }) => {
      await read("L-0013");
      await button(page, "Diğer işlemler").click();
      await page.getByRole("menuitem", { name: "Geri çağır" }).click();
      await field(dialog(page), "Neden").fill("Çatlak bulundu");
      await button(dialog(page), "Geri çağır").click();
      await said(page, "Kafe Çınar");
      await button(page, "Lotları bloke et").click();
      await said(page, /bloke edildi/);
    },
  },
  {
    id: "G7",
    budget: 3,
    run: async ({ page }) => {
      await menu(page, "Ürünler ve reçeteler");
      await openRow(page, /Meşe yemek masası/);
      await tab(page, /^Maliyet/);
      await said(page, /Standart maliyet/);
      await said(page, /UE-0005/);
    },
  },
  {
    id: "G8",
    budget: 6,
    run: async ({ page, read }) => {
      await read(CUPBOARD);
      await tab(page, /^Operasyonlar/);
      await button(page, /^Fasona gönder: CNC/).click();
      await find(picker(page, "Fason firması"), "Parlak Boya");
      await expect(field(dialog(page), "Miktar")).toHaveValue("8");
      await button(dialog(page), "Gönder").click();
      await button(page, "Dönüşü gir").click();
      await button(dialog(page), "Dönüşü kaydet").click();
      await expect(
        page.getByTestId("outsource").getByText("Döndü")
      ).toBeVisible();
    },
  },
  {
    id: "G9",
    budget: 4,
    run: async ({ page, read }) => {
      await read("L-0040");
      const grid = page.getByRole("grid", { name: "Ölçümler" });
      // The row's first cells are its name and its limits: the readings start at the third.
      await grid.locator('[data-cell="0:2"]').click();
      for (const row of [
        ["18", "19,5", "18"],
        ["u", "u", "u"],
      ]) {
        for (const value of row) {
          // At a person's pace: a burst of keys is a scanner's.
          await page.keyboard.type(value, { delay: 120 });
          await page.keyboard.press("Enter");
        }
        // Enter on the last reading goes to the next row's name.
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowRight");
      }
      await button(page, "Kontrolü tamamla").click();
      await said(page, /kaldı; uygunsuzluk açıldı/);
    },
  },
  {
    id: "G10",
    budget: 7,
    run: async ({ page }) => {
      await menu(page, "Kalite");
      await tab(page, /^Uygunsuzluklar/);
      await openRow(page, /MDF 18 mm.*Karar bekliyor/);
      await button(page, "Karar ver").click();
      await choose(picker(page, "Karar"), "Tedarikçiye dönüş");
      await field(dialog(page), "Kararın nedeni").fill("Kalın geldi");
      await button(dialog(page), "Kararı kaydet").click();
      await button(page, "Düzeltici faaliyet aç").click();
      await find(picker(page, "Sorumlu"), "Elif Su");
      await dialog(page).getByLabel("Son gün").fill("2027-01-15");
      await button(dialog(page), "Kaydet").click();
      await said(page, /DF-0003/);
    },
  },
  {
    id: "G11",
    budget: 4,
    run: async ({ page }) => {
      await menu(page, "Bakım");
      await button(page, "Bakım yapıldı: Panel testere").click();
      await field(dialog(page), "Yapılan iş").fill("Yağlandı");
      await button(dialog(page), "Kaydet").click();
      await expect(
        page.getByRole("row", { name: /Panel testere/ })
      ).toHaveCount(0);
    },
  },
  {
    id: "G12",
    budget: 3,
    run: async ({ page }) => {
      await menu(page, "Bakım");
      await button(page, "Arıza bildir").click();
      await find(picker(page, "Makine ya da kalıp"), "CNC freze");
      await field(dialog(page), "Ne oldu").fill("Mil durdu");
      await button(dialog(page), "Bildir").click();
      await expect(
        page.getByRole("tab", { name: /^Arızalar 2/ })
      ).toBeVisible();
    },
  },
];

const reader =
  (app: ElectronApplication, page: Page) =>
  async (code: string): Promise<void> => {
    await page.evaluate("window.clicks += 1");
    await scan(app, code);
  };

test("the main tasks stay within their clicks", async () => {
  test.setTimeout(300_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const read = reader(app, page);
  const over: string[] = [];
  for (const { budget, id, run } of TASKS) {
    await page.reload();
    await page.getByRole("heading", { name: "Bugün" }).first().waitFor();
    await page.evaluate(() => {
      const counted = window as unknown as { clicks: number };
      counted.clicks = 0;
      window.addEventListener("pointerdown", () => (counted.clicks += 1), true);
    });
    try {
      await test.step(id, () => run({ page, read }));
      const clicks = Number(await page.evaluate("window.clicks"));
      if (clicks > budget)
        over.push(`${id}: ${String(clicks)} clicks, not ${String(budget)}`);
      else console.log(`${id}: ${String(clicks)}/${String(budget)}`);
    } catch (error) {
      const path = test.info().outputPath(`${id}.png`);
      await page.screenshot({ path });
      over.push(`${id}: ${String(error).slice(0, 400)} (${path})`);
    }
  }
  await app.close();
  expect(over).toEqual([]);
});
