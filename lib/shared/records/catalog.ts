import { PRODUCT_FIELDS, SYSTEM_UNITS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";

import { PRODUCT_TYPE_OPTIONS } from "../lists";

const UNIT_OPTIONS = Object.freeze(
  SYSTEM_UNITS.map(({ name, symbol }) => ({ value: symbol, label: name }))
);

/**
 * Which day a lot carries, in the package's own words. A lot past its "son tüketim tarihi" is
 * neither used nor shipped; past its "tavsiye edilen tüketim tarihi" it is, with a reason
 * (engine document 3.4/14).
 */
const EXPIRY_KIND_OPTIONS = Object.freeze([
  { value: "none", label: "Tarihi yok" },
  { value: "use_by", label: "Son tüketim tarihi" },
  { value: "best_before", label: "Tavsiye edilen tüketim tarihi" },
] as const);

/**
 * Ürün (`catalog.product`): a domain-product card with one variant, in one of the four types.
 * Prices leave the VAT out. The critical level is of the whole stock.
 */
const PRODUCT = defineRecord({
  id: "product",
  module: "catalog",
  class: "main",
  channel: "catalog.product",
  terms: { one: "product", many: "product.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    code: { ...PRODUCT_FIELDS.code, label: "Ürün kodu" },
    type: {
      kind: "choice",
      label: "Tür",
      required: true,
      options: PRODUCT_TYPE_OPTIONS,
    },
    unit: { ...PRODUCT_FIELDS.unit, options: UNIT_OPTIONS },
    second_unit: {
      kind: "choice",
      label: "İkinci birim",
      options: UNIT_OPTIONS,
      help: "Reçetede ya da alışta başka birim de kullanılıyorsa seçin.",
    },
    second_factor: {
      kind: "number",
      label: "İkinci birimde ana birim miktarı",
      scale: "qty4",
      min: 1,
      help: "Bir koli 12 adetse 12 yazın.",
    },
    barcode: PRODUCT_FIELDS.barcode,
    lot_tracked: {
      kind: "boolean",
      label: "Lot takibi",
      help: "Her giriş bir lot olur; üretime ve sevke lotuyla çıkar.",
    },
    expiry_kind: {
      kind: "choice",
      label: "Lotun tarihi",
      required: true,
      options: EXPIRY_KIND_OPTIONS,
      visibleWhen: { field: "lot_tracked", is: true },
      help: "Ambalajda hangisi yazıyorsa onu seçin. Son tüketim tarihi geçen lot kullanılamaz ve sevk edilemez.",
    },
    warehouse: {
      kind: "ref",
      label: "Deposu",
      record: "warehouse",
      display: "name",
      table: "stock_warehouse",
      help: "Boş bırakılırsa türünün deposu kullanılır.",
    },
    critical: {
      kind: "number",
      label: "Kritik seviye",
      scale: "qty4",
      min: 0,
    },
    purchase_price: {
      ...PRODUCT_FIELDS.purchase_price,
      label: "Son alış fiyatı (KDV hariç)",
      help: "Mal kabul geldikçe yenilenir; maliyet hesabı bunu kullanır.",
    },
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Satış fiyatı (KDV hariç)",
    },
    vat_rate: { ...PRODUCT_FIELDS.vat_rate, label: "KDV oranı (%)" },
    opening_stock: {
      kind: "number",
      label: "Açılış stoğu",
      scale: "qty4",
      min: 1,
      help: "Yalnız yeni üründe; lotla izlenen ürünün stoğunu Mal kabul'le girin.",
    },
    active: PRODUCT_FIELDS.active,
    on_hand: PRODUCT_FIELDS.on_hand,
    standard_cost: {
      kind: "number",
      label: "Standart maliyet",
      scale: "price4",
      readOnly: true,
    },
    is_critical: { kind: "boolean", label: "Kritik", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "type", sortable: false },
      { field: "on_hand", sortable: false },
      { field: "critical", sortable: false },
      { field: "standard_cost", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "type", label: "Tür", field: "type", kind: "choice" },
      {
        id: "critical",
        label: "Kritik",
        field: "is_critical",
        kind: "boolean",
      },
      { id: "active", label: "Etkin", field: "active", kind: "boolean" },
    ],
  },
  import: {
    key: "code",
    headers: {
      name: ["Ürün adı", "Ürün", "Stok adı", "Malzeme"],
      code: ["Kod", "Stok kodu", "Malzeme kodu"],
      type: ["Ürün türü", "Cins"],
      opening_stock: ["Stok", "Miktar", "Eldeki"],
      purchase_price: ["Alış fiyatı", "Maliyet", "Birim fiyat"],
      sale_price: ["Satış fiyatı"],
      vat_rate: ["KDV", "KDV %"],
    },
    duplicates: ["barcode"],
  },
  export: {
    columns: [
      "code",
      "name",
      "type",
      "unit",
      "second_unit",
      "second_factor",
      "barcode",
      "lot_tracked",
      "expiry_kind",
      "critical",
      "purchase_price",
      "sale_price",
      "vat_rate",
      "on_hand",
    ],
  },
});

export { EXPIRY_KIND_OPTIONS, PRODUCT, UNIT_OPTIONS };
