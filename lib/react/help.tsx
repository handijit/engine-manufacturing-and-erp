import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "recipe",
    title: "Reçete yazmak ve değiştirmek",
    summary: "Bileşenleri, fireyi ve operasyonları ürünün sayfasında girin.",
    body: (
      <p>
        Ürünler ve reçeteler &gt; ürün &gt; Reçete sekmesindedir. Emirde
        kullanılan reçete değişmez: ⋯ menüsündeki Reçetenin yeni sürümü ile
        kopyasını açın, düzenleyip Yürürlüğe al&apos;a basın. Eski emirler eski
        sürümle kalır.
      </p>
    ),
    keywords: ["bom", "ürün ağacı", "fire", "sürüm", "operasyon"],
    screens: ["products", "product"],
    route: { view: "products" },
  },
  {
    id: "order",
    title: "Sipariş almak ve sevk etmek",
    summary: "Siparişi yazın; emir ve sevk onun sayfasından açılır.",
    body: (
      <p>
        Siparişin Üretim sekmesinde açılan emirleri, Sevk sekmesinde gidenleri
        görürsünüz. Sevk et&apos;te tarihi en yakın lotlar önce önerilir; koliyi
        okutunca içindekiler eklenir. Sevk fişi irsaliyenin yerine geçmez;
        e-irsaliyenin numarasını sevke yazın.
      </p>
    ),
    keywords: ["müşteri", "termin", "irsaliye", "koli"],
    screens: ["orders", "order", "shipment", "new-shipment"],
    route: { view: "orders" },
  },
  {
    id: "work-order",
    title: "Üretim emri açmak",
    summary: "Emri açın, biteni girin; emir kendiliğinden kapanır.",
    body: (
      <p>
        Emri aç deyince operasyonlar istasyonların sırasına girer; eksik malzeme
        yazar ama işi durdurmaz. Biten ürünü Mamul gir ile yazın; operasyonu
        olmayan emirde bozuk çıkanı aynı pencerede Fire&apos;ye yazın. Lotu
        izlenmeyen malzeme reçeteye göre stoktan düşer, planlanan miktar dolunca
        emir kapanır. Lotu izlenen malzemeyi Malzeme çek&apos;te lot etiketini
        okutarak seçin. Yanlış girişi Malzemeler sekmesinden geri alırsınız;
        emir kapandıysa yeniden açılır. Gerçekleşen maliyet Maliyet
        sekmesindedir.
      </p>
    ),
    keywords: ["iş emri", "föy", "malzeme çekme", "mamul"],
    screens: ["work-orders", "work-order"],
    route: { view: "work-orders" },
  },
  {
    id: "cards",
    title: "Atölyede kart okutmak",
    summary: "Önce föydeki operasyonu, sonra komutu okutun.",
    body: (
      <p>
        Başlat, Duraklat ve Bitir tek okutmadır. Sağlam ve Fire&apos;den sonra
        adedi rakam kartlarıyla okutup Onay&apos;ı okutun; firede önce nedeni
        okutulur. Kartları Atölye &gt; ⋯ &gt; Atölye kartlarını yazdır ile
        basın.
      </p>
    ),
    keywords: ["barkod", "okuyucu", "komut kartı", "duruş"],
    screens: ["workshop", "work-order"],
    route: { view: "workshop" },
  },
  {
    id: "outsource",
    title: "Fasona iş göndermek",
    summary: "Operasyonu firmaya gönderin, döneni girin.",
    body: (
      <p>
        Üretim emrinin Operasyonlar sekmesinde Fasona gönderFasona
        gönder&apos;eapos;e basın. Fasondaki işler Atölye &gt; Fason&apos;dadır;
        Dönüşü gir ile sağlamı ve fireyi yazın. Kısmen dönebilir, kalanı firmada
        bekler.
      </p>
    ),
    keywords: ["fason", "dış işlem", "dönüş"],
    screens: ["workshop", "outsource"],
    route: { view: "workshop", tab: "outsource" },
  },
  {
    id: "receipt",
    title: "Mal kabul yapmak",
    summary: "Geleni lotuyla ve tarihiyle stoğa alın.",
    body: (
      <p>
        F3 ile her yerden açılır. Alış siparişinden açarsanız kalan miktarlar
        yazılı gelir. Lot no boş kalırsa program verir. Yanlış girilen kabulü
        sayfasından iptal edin; stok geri çıkar.
      </p>
    ),
    keywords: ["irsaliye", "lot", "stok girişi", "tedarikçi"],
    screens: ["stock", "receipt", "new-receipt", "purchase-order"],
    route: { view: "new-receipt" },
  },
  {
    id: "lots",
    title: "Lotu izlemek ve geri çağırmak",
    summary: "Lot nereden geldi, neye girdi, kime gitti.",
    body: (
      <p>
        Lotun sayfasındaki Geriye ve İleriye sekmeleri bütün zinciri gösterir.
        Sorun varsa Geri çağır&apos;a basın: etkilenen lotlar ve müşteriler
        listelenir, Lotları bloke et hepsini durdurur. Son tüketim tarihi geçen
        lot kullanılamaz ve sevk edilemez.
      </p>
    ),
    keywords: ["izlenebilirlik", "skt", "tett", "bloke", "karantina"],
    screens: ["stock", "lot", "recall"],
    route: { view: "stock", tab: "lots" },
  },
  {
    id: "count",
    title: "Sayım yapmak",
    summary: "Depoyu seçin, saydığınızı yazın, kaydedin.",
    body: (
      <p>
        Stok &gt; Sayım&apos;da yalnız miktarını yazdığınız satırların stoğu
        düzeltilir; ötekiler olduğu gibi kalır. Listede olmayan ürünü okutarak
        ekleyin.
      </p>
    ),
    keywords: ["envanter", "stok farkı"],
    screens: ["stock"],
    route: { view: "stock", tab: "count" },
  },
  {
    id: "quality",
    title: "Kontrol ve uygunsuzluk",
    summary: "Ölçüleri girin; kalan lota karar verin.",
    body: (
      <p>
        Kontrol planı olan ürün gelince ya da üretilince kontrol kendiliğinden
        açılır ve lot karantinada bekler. Kalan kontrolde uygunsuzluk açılır:
        kararı yazın, gerekiyorsa düzeltici faaliyet açın.
      </p>
    ),
    keywords: ["karantina", "ölçüm", "dönüş", "döf"],
    screens: ["quality", "inspection", "nonconformity", "action"],
    route: { view: "quality" },
  },
  {
    id: "maintenance",
    title: "Bakım planı ve arıza",
    summary: "Günü ya da sayacı gelen bakım kendiliğinden listelenir.",
    body: (
      <p>
        Planı makinenin kaydında yazın: her 3 ayda bir ya da her 50.000 baskıda
        bir gibi. Kalıbın sayacı üretimden kendiliğinden artar. Arıza bildir ile
        yazılan arıza giderilene kadar istasyonunda uyarı çıkar.
      </p>
    ),
    keywords: ["makine", "kalıp", "sayaç", "arıza"],
    screens: ["maintenance", "equipment"],
    route: { view: "maintenance" },
  },
  {
    id: "purchasing",
    title: "Eksik malzemeyi sipariş etmek",
    summary: "İhtiyaçlar listesi emirlerden ve kritik seviyeden çıkar.",
    body: (
      <p>
        Listeden seçip Sipariş oluştur&apos;a basın; her tedarikçiye ayrı taslak
        açılır. Program siparişi göndermez: formunu yazdırıp ya da PDF alıp siz
        gönderin.
      </p>
    ),
    keywords: ["satın alma", "kritik stok", "alış"],
    screens: ["purchasing", "purchase-order"],
    route: { view: "purchasing" },
  },
  {
    id: "cost",
    title: "Maliyet nasıl hesaplanır",
    summary: "Malzeme, işçilik ve makine, genel gider.",
    body: (
      <p>
        Malzemenin fiyatı ve genel gider oranı Ürünler ve reçeteler &gt;
        Kurallar&apos;dadır; istasyonun saat ücreti Atölye &gt; İş
        istasyonları&apos;nda. Standart maliyet her gece yenilenir; ⋯ &gt;
        Standart maliyetleri yenile ile hemen hesaplatın.
      </p>
    ),
    keywords: ["genel gider", "saat ücreti", "standart maliyet"],
    screens: ["products", "product", "work-order"],
    route: { view: "products", tab: "rules" },
  },
  {
    id: "document-choices",
    title: "Belgede ne görüneceğini seçmek",
    summary:
      "Ayarlar > Belge seçenekleri: logo, telefon, imza yeri ve alt not.",
    body: (
      <p>
        Seçtikleriniz bundan sonra kesilen belgelerde geçerlidir; kesilmiş belge
        olduğu gibi kalır. Mal kabul, sevk ve fason sevk fişinde imza yeri hep
        basılır.
      </p>
    ),
    keywords: ["logo", "imza", "kaşe", "not", "belge", "telefon"],
    screens: ["settings"],
    route: { view: "settings", section: "documents" },
  },
  {
    id: "backup",
    title: "Yedek almak ve geri yüklemek",
    summary: "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
    body: (
      <p>
        Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
        Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
        seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
      </p>
    ),
    keywords: ["yedek", "geri yükle", "usb"],
    screens: ["settings"],
    route: { view: "settings", section: "backup" },
  },
];

export { HELP };
