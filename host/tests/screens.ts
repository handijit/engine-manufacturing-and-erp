// Every screen, tab and dialog of the engine, as a user reaches it: what qa walks and what the
// screenshots show.
import { leaveTo } from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import type { Page } from "@playwright/test";

import { orderNumber, settings } from "./drive";

/** qa hands its structural page; the program's page is Playwright's. */
export const asPage = (page: QaPage): Page => page as unknown as Page;

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
});
/** Ayarlar is a closed list. */
const SETTINGS = [
  "Firma",
  "Belge seçenekleri",
  "Görünüm",
  "Belge serileri",
  "İçe ve dışa aktarma",
  "Yedekleme",
  "Örnek veri",
  "Lisans",
] as const;

type Step = (page: Page) => Promise<unknown>;
const steps =
  (...all: readonly Step[]) =>
  async (page: QaPage): Promise<void> => {
    for (const step of all) await step(asPage(page));
  };
const at =
  (item: string): Step =>
  (page) =>
    leaveTo(page as unknown as QaPage, item);
const tab =
  (name: string): Step =>
  async (page) => {
    const one = page.getByRole("tab", { name: new RegExp(`^${name}`) });
    await one.click();
    // Its list is there with it: a row pressed before is one of the tab left behind.
    await one.and(page.locator('[aria-selected="true"]')).waitFor();
  };
/** Opens the first record of a list, or the first whose row has `text`. */
const row =
  (text = /./): Step =>
  (page) =>
    // A row's own link is its first: the others open what the row names.
    page
      .locator("tbody")
      .getByRole("row", { name: text })
      .first()
      .locator("[data-ui-record-link]")
      .filter({ visible: true })
      .first()
      .click();
const press =
  (name: string | RegExp): Step =>
  (page) =>
    page
      .getByRole("button", { name, exact: typeof name === "string" })
      .first()
      .click();
const pickMore =
  (name: string): Step =>
  async (page) => {
    await press("Diğer işlemler")(page);
    await page.getByRole("menuitem", { name, exact: true }).click();
  };

const dialog = (name: string, button: string | RegExp = name) => ({
  name,
  open: steps(press(button)),
});
/** A dialog under the page's "Diğer işlemler". */
const more = (name: string) => ({ name, open: steps(pickMore(name)) });

/** Reports of what stands open now: they have no day to pick, or work out what is open. */
const OPEN_REPORTS = [
  "Sipariş ilerlemesi ve termin",
  "Düzeltici faaliyetler",
  "Fasondaki işler",
  "Üretim emri maliyeti",
] as const;

/** Pages that write a new paper: a button opens them. */
const WRITTEN_ON: readonly string[] = ["Sevk et", "Yeni mal kabul"];

/**
 * Every screen of the engine; the read-only turn opens nothing to write on, its ways in are greyed.
 * A menu item comes back on the tab it was left on: a page with tabs is opened on one by name.
 */
export const screens = ({ hasDialogs }: { readonly hasDialogs: boolean }) =>
  [
    {
      name: "Bugün",
      open: { menu: "Bugün" },
      dialogs: [dialog("Yeni üretim emri")],
    },
    {
      name: "Siparişler",
      open: steps(at("Siparişler"), tab("Açık")),
      tabs: [
        "Açık",
        "Üretimde",
        "Sevke hazır",
        "Sevk edildi",
        "Tümü",
        "Sevkler",
        "Müşteriler",
      ],
    },
    {
      name: "Yeni sipariş",
      open: steps(at("Siparişler"), tab("Açık")),
      dialogs: [dialog("Yeni sipariş")],
    },
    {
      name: "Sipariş",
      // Made by its own work orders and sent.
      open: steps(at("Siparişler"), tab("Tümü"), row(orderNumber(2))),
      tabs: ["Özet", "Satırlar", "Üretim", "Sevk"],
    },
    {
      name: "Sevk",
      open: steps(at("Siparişler"), tab("Sevkler"), row()),
      dialogs: [more("İrsaliye no yaz"), more("İptal et")],
    },
    {
      name: "Sevk et",
      open: steps(at("Siparişler"), tab("Sevkler"), press("Sevk et")),
    },
    {
      name: "Müşteri",
      open: steps(at("Siparişler"), tab("Müşteriler"), row()),
    },
    {
      name: "Üretim emirleri",
      open: steps(at("Üretim emirleri"), tab("Taslak")),
      tabs: ["Taslak", "Sırada", "Üretimde", "Tamamlandı", "Tümü"],
    },
    {
      name: "Taslak üretim emri",
      open: steps(at("Üretim emirleri"), tab("Taslak"), row()),
      dialogs: [dialog("Emri başlat", "Başlat")],
    },
    {
      name: "Üretim emri",
      open: steps(at("Üretim emirleri"), tab("Üretimde"), row()),
      tabs: [
        "Özet",
        "Malzemeler",
        "Operasyonlar",
        "Lotlar",
        "Kalite",
        "Maliyet",
        "Geçmiş",
      ],
    },
    {
      name: "Atölye",
      open: steps(at("Atölye"), tab("İş sırası")),
      tabs: [
        "İş sırası",
        "Çalışan operasyonlar",
        "Fason",
        "İş istasyonları",
        "Duruş ve fire nedenleri",
      ],
    },
    {
      name: "Atölye: istasyonlar",
      open: steps(at("Atölye"), tab("İş istasyonları")),
      dialogs: [dialog("Yeni iş istasyonu")],
    },
    {
      name: "Atölye: nedenler",
      open: steps(at("Atölye"), tab("Duruş")),
      dialogs: [dialog("Yeni neden")],
    },
    {
      name: "Fason iş",
      open: steps(at("Atölye"), tab("Fason"), row()),
      tabs: ["Özet", "Dönüşler"],
      dialogs: [dialog("Dönüşü gir")],
    },
    {
      name: "Stok",
      open: steps(at("Stok"), tab("Stok")),
      tabs: [
        "Stok",
        "Lotlar",
        "Hareketler",
        "Mal kabuller",
        "İadeler",
        "Koliler",
        "Geri çağırmalar",
        "Sayım",
        "Depolar",
      ],
    },
    {
      name: "Stok: depolar",
      open: steps(at("Stok"), tab("Depolar")),
      dialogs: [dialog("Yeni depo")],
    },
    {
      name: "Stok: iadeler",
      open: steps(at("Stok"), tab("İadeler")),
      dialogs: [dialog("Tedarikçiye iade et")],
    },
    {
      name: "Yeni mal kabul",
      open: steps(at("Stok"), tab("Mal kabuller"), press("Mal kabul")),
    },
    {
      name: "Lot",
      // Tables with their parts, their control, their fault and the customers they went to.
      open: steps(at("Stok"), tab("Lotlar"), row(/L-0020/)),
      tabs: ["Özet", "Geriye", "İleriye", "Kalite", "Hareketler"],
      dialogs: [
        more("Etiket bas"),
        more("Durumu değiştir"),
        more("Geri çağır"),
        more("İmha et"),
      ],
    },
    {
      name: "Mal kabul",
      open: steps(at("Stok"), tab("Mal kabuller"), row()),
      dialogs: [dialog("Lot etiketi bas"), more("İptal et")],
    },
    {
      name: "Koli",
      open: steps(at("Stok"), tab("Koliler"), row()),
      tabs: ["İçerik", "Özet"],
    },
    {
      name: "Kalite",
      open: steps(at("Kalite"), tab("Bekleyen kontroller")),
      tabs: [
        "Bekleyen kontroller",
        "Kontroller",
        "Uygunsuzluklar",
        "Düzeltici faaliyetler",
        "Kontrol planları",
      ],
      dialogs: [dialog("Kontrol başlat")],
    },
    {
      name: "Kalite: uygunsuzluklar",
      open: steps(at("Kalite"), tab("Uygunsuzluklar")),
      dialogs: [dialog("Uygunsuzluk aç")],
    },
    {
      name: "Kalite: faaliyetler",
      open: steps(at("Kalite"), tab("Düzeltici faaliyetler")),
      dialogs: [dialog("Düzeltici faaliyet aç")],
    },
    {
      name: "Kalite: planlar",
      open: steps(at("Kalite"), tab("Kontrol planları")),
      dialogs: [
        dialog("Yeni kontrol planı"),
        { name: "Kontrol planı", open: steps(row()) },
      ],
    },
    {
      name: "Bekleyen kontrol",
      open: steps(at("Kalite"), tab("Bekleyen kontroller"), row()),
    },
    {
      name: "Biten kontrol",
      open: steps(at("Kalite"), tab("Kontroller"), row(/Geçti|Kaldı/)),
    },
    {
      name: "Uygunsuzluk",
      open: steps(at("Kalite"), tab("Uygunsuzluklar"), row(/Karar bekliyor/)),
      tabs: ["Özet", "Ekler"],
      dialogs: [dialog("Karar ver"), more("Düzeltici faaliyet aç")],
    },
    {
      name: "Düzeltici faaliyet",
      open: steps(at("Kalite"), tab("Düzeltici faaliyetler"), row(/Açık/)),
      dialogs: [dialog("Tamamla"), more("Düzenle")],
    },
    {
      name: "Bakım",
      open: steps(at("Bakım"), tab("Yaklaşan bakım")),
      tabs: ["Yaklaşan bakım", "Arızalar", "Makineler ve kalıplar"],
    },
    {
      name: "Bakım: yaklaşan",
      open: steps(at("Bakım"), tab("Yaklaşan bakım")),
      dialogs: [
        dialog("Arıza bildir"),
        dialog("Bakım yapıldı", /^Bakım yapıldı/),
      ],
    },
    {
      name: "Bakım: arızalar",
      open: steps(at("Bakım"), tab("Arızalar")),
      dialogs: [dialog("Giderildi", /^Giderildi/)],
    },
    {
      name: "Bakım: yeni makine",
      open: steps(at("Bakım"), tab("Makineler")),
      dialogs: [dialog("Yeni makine ya da kalıp")],
    },
    {
      name: "Makine",
      open: steps(at("Bakım"), tab("Makineler"), row()),
      tabs: ["Özet", "Bakım planları", "Yapılan bakımlar", "Arızalar", "Ekler"],
      dialogs: [more("Düzenle")],
    },
    {
      name: "Satın alma",
      open: steps(at("Satın alma"), tab("İhtiyaçlar")),
      tabs: ["İhtiyaçlar", "Siparişler", "Tedarikçiler"],
    },
    {
      name: "Satın alma: ihtiyaçlar",
      open: steps(at("Satın alma"), tab("İhtiyaçlar")),
      dialogs: [dialog("Sipariş oluştur")],
    },
    {
      name: "Alış siparişi",
      open: steps(at("Satın alma"), tab("Siparişler"), row()),
      tabs: ["Özet", "Mal kabuller"],
    },
    {
      name: "Ürünler ve reçeteler",
      open: steps(at("Ürünler ve reçeteler"), tab("Mamuller")),
      tabs: ["Mamuller", "Yarı mamuller", "Hammaddeler", "Tümü", "Kurallar"],
    },
    {
      name: "Yeni ürün",
      open: steps(at("Ürünler ve reçeteler"), tab("Mamuller")),
      dialogs: [dialog("Yeni ürün")],
    },
    {
      name: "Ürün",
      open: steps(at("Ürünler ve reçeteler"), tab("Mamuller"), row()),
      tabs: ["Özet", "Reçete", "Operasyonlar", "Maliyet", "Stok"],
      dialogs: [dialog("Üretim emri aç"), more("Düzenle")],
    },
    {
      name: "Personel",
      open: steps(at("Personel"), tab("Çalışanlar")),
      tabs: ["Çalışanlar", "Ayrılanlar", "Tümü"],
      dialogs: [
        dialog("Yeni personel"),
        { name: "Personeli düzenle", open: steps(row()) },
      ],
    },
    { name: "Raporlar", open: { menu: "Raporlar" } },
    ...SETTINGS.map(section),
    {
      name: "Yeni belge serisi",
      open: steps((page) => settings(page, "Belge serileri")),
      dialogs: [
        dialog("Yeni belge serisi"),
        { name: "Belge serisi", open: steps(row()) },
      ],
    },
    ...OPEN_REPORTS.map((title) => ({
      name: `Rapor: ${title}`,
      open: steps(at("Raporlar"), press(new RegExp(`^${title}`))),
    })),
  ]
    .filter(({ name }) => hasDialogs || !WRITTEN_ON.includes(name))
    .map((route) => (hasDialogs ? route : { ...route, dialogs: [] }));
