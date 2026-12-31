import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";
import type { MenuItemId } from "@handijitcom/engine-manufacturing-and-erp";

import { MENU, SETTINGS_ITEM } from "./menu";
import type { Route } from "./routes";

const { action, listRow, nextStep, tab } = tourTargets;

/** What the general tour says of each menu item; an item without its words does not compile. */
const STOPS: Readonly<Record<MenuItemId, string>> = {
  today:
    "Termini gelen ve eksik malzemeli emirler, bekleyen kontroller ve arızalar burada toplanır. Bir kutuya tıklayınca listesi açılır.",
  orders:
    "Müşterinin istediğini ve terminini buraya yazarsınız. Üretim emri ve sevk siparişin sayfasından açılır.",
  workOrders:
    "Ne üretildiği, hangi operasyonda olduğu ve kaça mal olduğu emrin sayfasındadır.",
  workshop:
    "Her istasyonun iş sırası buradadır; kartı sürükleyerek sırayı değiştirirsiniz. Fasondaki işler de bu sayfadadır.",
  stock:
    "Ürünler, lotlar, koliler ve hareketler buradadır. Gelen malı Mal kabul ile alırsınız.",
  quality:
    "Kontrol bekleyen lotlar, uygunsuzluklar ve düzeltici faaliyetler burada izlenir.",
  maintenance:
    "Bakımı yaklaşan makineler ve kalıplar burada görünür. Arızayı da buradan bildirirsiniz.",
  purchasing:
    "Üretim için eksik malzemeler kendiliğinden listelenir; seçip tedarikçiye sipariş açarsınız.",
  products:
    "Ürünün neden yapıldığı, operasyonları ve standart maliyeti kendi sayfasındadır.",
  staff:
    "Çalışanlarınız buradadır. Barkod kartını basarsanız atölyede işi kimin yaptığı kart okutularak yazılır.",
  reports:
    "Üretim, fire, duruş, maliyet ve izlenebilirlik raporları buradadır. Yazdırabilir ya da Excel'e aktarabilirsiniz.",
};

/** Every item of the program's menu in its own order, then the two that stand under it. */
const generalTour = (menu: readonly MenuItemId[]): GuidedTour<Route> => ({
  id: "general",
  title: "Programı tanıyın",
  summary: "Sol menünün her bölümü, baştan sona.",
  steps: [
    ...menu.map((item) => ({
      id: item,
      target: tourTargets.menu(MENU[item].label),
      title: MENU[item].label,
      content: STOPS[item],
      placement: "right" as const,
      route: MENU[item].route,
    })),
    {
      id: SETTINGS_ITEM.id,
      target: tourTargets.menu("Ayarlar"),
      title: "Ayarlar",
      content:
        "Firma bilgileriniz, belge numaraları, dosyadan aktarma, yedekleme ve lisans buradadır.",
      placement: "right" as const,
      route: SETTINGS_ITEM.route,
    },
    {
      id: "help",
      target: tourTargets.menu("Yardım"),
      title: "Yardım",
      content:
        "Takıldığınızda buraya ya da F1'e basın. Açık sayfanın konusu önce gelir; bu turlar da oradadır.",
      placement: "right" as const,
      route: { view: "today" },
    },
  ],
});

/** The tours of the main tasks (program-docs `ux/`). */
const TASK_TOURS: readonly GuidedTour<Route>[] = [
  {
    id: "recipe",
    title: "Ürünü ve reçetesini yazın",
    summary: "Ürünü ekleyin, bileşenlerini ve operasyonlarını girin.",
    steps: [
      {
        id: "product",
        target: action("Yeni ürün"),
        title: "Ürünü ekleyin",
        content:
          "Adını, türünü ve birimini yazın. Lot takibini açarsanız her giriş kendi lotuyla izlenir.",
        route: { view: "products" },
      },
      {
        id: "recipe",
        target: tab("Reçete"),
        title: "Reçetesini yazın",
        content:
          "Bileşenleri, fire oranını ve operasyonları girin, sonra yürürlüğe alın. Emir açılınca reçetenin o günkü hâli emre kopyalanır.",
        route: { view: "products" },
        open: listRow,
      },
      {
        id: "cost",
        target: tab("Maliyet"),
        title: "Maliyeti görün",
        content:
          "Malzeme, işçilik ve genel giderden standart maliyet hesaplanır; son emrin gerçekleşen maliyetiyle yan yana durur.",
        route: { view: "products" },
        open: listRow,
      },
    ],
  },
  {
    id: "produce",
    title: "Siparişten üretime geçin",
    summary: "Siparişi yazın, emri açıp başlatın, föyü basın.",
    steps: [
      {
        id: "order",
        target: action("Yeni sipariş"),
        title: "Siparişi yazın",
        content:
          "Müşteriyi, ürünleri ve termini girin. Siparişin sayfasında Üretim emri aç'a basınca eksik kalan miktar için emir açılır, operasyonları istasyonların sırasına girer.",
        route: { view: "orders" },
      },
      {
        id: "release",
        target: nextStep,
        title: "Biteni girin",
        content:
          "Sıradaki adım tek düğmededir. Mamul gir ile biten ürün depoya girer, lotu izlenmeyen malzeme stoktan düşer; miktar dolunca emir kapanır.",
        // Named, for the page comes back on the tab it was left on: a finished order has no button.
        route: { view: "work-orders", tab: "released" },
        open: listRow,
      },
    ],
  },
  {
    id: "scan",
    title: "Atölyede okutarak kayıt girin",
    summary: "Föy ve kartlarla, klavyesiz.",
    steps: [
      {
        id: "queue",
        target: tab("İş sırası"),
        title: "Sırayı görün",
        content:
          "Föydeki operasyon barkodunu, ardından Başlat kartını okutun. Okuyucu hangi ekran açık olursa olsun çalışır.",
        route: { view: "workshop" },
      },
      {
        id: "running",
        target: tab("Çalışan operasyonlar"),
        title: "Adedi ve fireyi yazın",
        content:
          "Sağlam ya da Fire kartını, sonra adedi okutun. Kartları Atölye'nin ⋯ menüsünden basarsınız; aynı kayıt ekrandan da girilir.",
        route: { view: "workshop", tab: "running" },
      },
    ],
  },
  {
    id: "purchase",
    title: "Eksik malzemeyi alın",
    summary: "İhtiyaçtan siparişe, siparişten stoğa.",
    steps: [
      {
        id: "needs",
        target: action("Sipariş oluştur"),
        title: "Eksikleri sipariş edin",
        content:
          "Açık emirlerin eksiği ve kritik seviyenin altındakiler listelenir. İstediklerinizi işaretleyip siparişi oluşturun.",
        route: { view: "purchasing" },
      },
      {
        id: "receipt",
        target: action("Mal kabul"),
        title: "Geleni kabul edin",
        content:
          "Miktarı, tedarikçinin lot numarasını ve tarihini yazın. Kontrol planı olan ürünün lotu kontrolden geçene kadar karantinada bekler.",
        route: { view: "stock", tab: "receipts" },
      },
    ],
  },
  {
    id: "trace",
    title: "Bir lotun izini sürün",
    summary: "Nereden geldi, neye girdi, kime gitti.",
    steps: [
      {
        id: "lots",
        target: tab("Lotlar"),
        title: "Lotu bulun",
        content:
          "Lot numarasını arayın ya da etiketini okutun; okutunca lotun sayfası açılır.",
        route: { view: "stock", tab: "lots" },
      },
      {
        id: "forward",
        target: tab("İleriye"),
        title: "Gittiği yeri görün",
        content:
          "Lotun girdiği ürünler ve sevk edildiği müşteriler burada. Sorun varsa ⋯ menüsündeki Geri çağır hepsini listeler, tek düğmeyle bloke edersiniz.",
        route: { view: "stock", tab: "lots" },
        open: listRow,
      },
    ],
  },
  {
    id: "quality",
    title: "Kontrolü girin, uygunsuzluğu kapatın",
    summary: "Ölçün, karar verin, yinelenmesini önleyin.",
    steps: [
      {
        id: "pending",
        target: tab("Bekleyen kontroller"),
        title: "Kontrolü girin",
        content:
          "Kontrolü açıp ölçüleri tabloya yazın. Sınır dışı değer kırmızı görünür; geçen lot serbest kalır.",
        route: { view: "quality" },
      },
      {
        id: "decide",
        target: tab("Uygunsuzluklar"),
        title: "Kararı yazın",
        content:
          "Kalan lot için kabul, yeniden işleme, hurda ya da tedarikçiye dönüş seçin. İade sevki ve stok çıkışı kendiliğinden yazılır.",
        route: { view: "quality", tab: "nonconformities" },
      },
    ],
  },
  {
    id: "maintenance",
    title: "Bakımı ve arızayı izleyin",
    summary: "Planı yazın, yapılanı işaretleyin.",
    steps: [
      {
        id: "due",
        target: tab("Yaklaşan bakım"),
        title: "Yaklaşan bakımlar",
        content:
          "Günü ya da sayacı gelen bakımlar burada görünür. Bakım yapıldı ile yazınca sıradaki tarih kendiliğinden hesaplanır.",
        route: { view: "maintenance" },
      },
      {
        id: "breakdown",
        target: action("Arıza bildir"),
        title: "Arızayı bildirin",
        content:
          "Arızalı makinenin istasyonunda iş sırasında ve emir başlatılırken uyarı çıkar.",
        route: { view: "maintenance" },
      },
    ],
  },
];

/**
 * The guided tours (TASARIM section 11): the general one first, which the first start offers, then
 * one for each main task of the engine.
 */
const toursOf = (menu: readonly MenuItemId[]): readonly GuidedTour<Route>[] => [
  generalTour(menu),
  ...TASK_TOURS,
];

export { toursOf };
