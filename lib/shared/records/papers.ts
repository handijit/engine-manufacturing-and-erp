import { seriesFields } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

import {
  CUSTOMER_ORDER_STATUS_OPTIONS,
  PURCHASE_ORDER_STATUS_OPTIONS,
  RECEIPT_STATUS_OPTIONS,
  SHIPMENT_STATUS_OPTIONS,
} from "../lists";

const firm = (label: string) =>
  ({
    contact: {
      kind: "ref",
      label,
      record: "contact",
      display: "name",
      table: "party_contact",
      required: true,
    },
    contact_name: { kind: "text", label: `${label} adı`, readOnly: true },
    contact_phone: { kind: "phone", label: "Telefon", readOnly: true },
    work: { kind: "text", label: "Ürünler", readOnly: true },
  }) as const;
/** What an amount is in a list: nothing when the paper has none. */
const TOTAL = {
  kind: "number",
  label: "Tutar (KDV hariç)",
  scale: "kurus",
  readOnly: true,
} as const;
/** The discount of a whole order: what it comes to, and its rate when it was given as one. */
const DISCOUNT = {
  discount: {
    kind: "number",
    label: "İskonto",
    scale: "kurus",
    readOnly: true,
  },
  discount_rate: {
    kind: "number",
    label: "İskonto (%)",
    scale: "pct2",
    readOnly: true,
  },
} as const;
const NUMBER = {
  kind: "code",
  label: "No",
  readOnly: true,
  search: true,
} as const;
const DATE = { kind: "date", label: "Tarih", required: true } as const;
const NOTE = {
  kind: "text",
  label: "Not",
  multiline: true,
  maxLength: 1_000,
} as const;
const PRODUCT_COLUMN = {
  kind: "ref",
  label: "Ürün",
  record: "product",
  display: "name",
  table: "product_product",
  required: true,
} as const;
const QUANTITY_COLUMN = {
  kind: "number",
  label: "Miktar",
  scale: "qty4",
  required: true,
  min: 1,
} as const;
const PRICE_COLUMN = {
  kind: "number",
  label: "Birim fiyat (KDV hariç)",
  scale: "price4",
  min: 0,
} as const;
const LINE_COUNT = {
  kind: "integer",
  label: "Satır",
  readOnly: true,
} as const;

/**
 * Sipariş (`orders.order`): what a customer wants and by when. It is a draft, free to change, until
 * it is approved or its first work order or shipment is made; its termin changes after that too.
 */
const CUSTOMER_ORDER = defineRecord({
  id: "customer_order",
  module: "orders",
  class: "main",
  channel: "orders.order",
  terms: { one: "customerOrder", many: "customerOrder.plural" },
  fields: {
    number: NUMBER,
    ...firm("Müşteri"),
    date: DATE,
    due_on: { kind: "date", label: "Termin", required: true },
    customer_ref: {
      kind: "text",
      label: "Müşterinin sipariş no'su",
      maxLength: 60,
      search: true,
    },
    lines: {
      kind: "rows",
      label: "Satırlar",
      required: true,
      maxRows: 500,
      columns: {
        product: PRODUCT_COLUMN,
        quantity: QUANTITY_COLUMN,
        unit_price: PRICE_COLUMN,
      },
    },
    note: NOTE,
    line_count: LINE_COUNT,
    total: TOTAL,
    ...DISCOUNT,
    made_rate: {
      kind: "number",
      label: "Üretilen (%)",
      scale: "pct2",
      readOnly: true,
    },
    shipped_rate: {
      kind: "number",
      label: "Sevk (%)",
      scale: "pct2",
      readOnly: true,
    },
    status: {
      kind: "choice",
      label: "Durum",
      options: CUSTOMER_ORDER_STATUS_OPTIONS,
      readOnly: true,
    },
    is_late: { kind: "boolean", label: "Termini geçti", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "contact_name" },
      { field: "work", sortable: false },
      { field: "total", sortable: false },
      { field: "discount", sortable: false },
      { field: "made_rate", sortable: false },
      { field: "shipped_rate", sortable: false },
      { field: "status", sortable: false },
      { field: "due_on" },
      { field: "number" },
      { field: "date" },
      { field: "contact_phone", sortable: false },
      { field: "customer_ref", sortable: false },
    ],
    defaultSort: { field: "due_on", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "contact", label: "Müşteri", field: "contact", kind: "ref" },
      {
        id: "late",
        label: "Termini geçen",
        field: "is_late",
        kind: "boolean",
      },
    ],
  },
  export: {
    columns: [
      "contact_name",
      "work",
      "total",
      "discount",
      "made_rate",
      "shipped_rate",
      "status",
      "due_on",
      "number",
      "date",
      "contact_phone",
      "customer_ref",
      "note",
    ],
  },
});

/** Alış siparişi (`purchasing.order`): what is asked of a supplier; a draft until it is given. */
const PURCHASE_ORDER = defineRecord({
  id: "purchase_order",
  module: "purchasing",
  class: "main",
  channel: "purchasing.order",
  terms: { one: "purchaseOrder", many: "purchaseOrder.plural" },
  fields: {
    number: NUMBER,
    ...firm("Tedarikçi"),
    date: DATE,
    due_on: { kind: "date", label: "Beklenen tarih" },
    lines: {
      kind: "rows",
      label: "Satırlar",
      required: true,
      maxRows: 500,
      columns: {
        product: PRODUCT_COLUMN,
        quantity: QUANTITY_COLUMN,
        unit_price: PRICE_COLUMN,
      },
    },
    note: NOTE,
    line_count: LINE_COUNT,
    total: TOTAL,
    ...DISCOUNT,
    received_rate: {
      kind: "number",
      label: "Gelen (%)",
      scale: "pct2",
      readOnly: true,
    },
    status: {
      kind: "choice",
      label: "Durum",
      options: PURCHASE_ORDER_STATUS_OPTIONS,
      readOnly: true,
    },
    is_late: { kind: "boolean", label: "Gecikti", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "contact_name" },
      { field: "work", sortable: false },
      { field: "total", sortable: false },
      { field: "discount", sortable: false },
      { field: "received_rate", sortable: false },
      { field: "status", sortable: false },
      { field: "due_on" },
      { field: "number" },
      { field: "date" },
      { field: "contact_phone", sortable: false },
    ],
    defaultSort: { field: "number", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "contact", label: "Tedarikçi", field: "contact", kind: "ref" },
      { id: "late", label: "Geciken", field: "is_late", kind: "boolean" },
    ],
  },
  export: {
    columns: [
      "contact_name",
      "work",
      "total",
      "discount",
      "received_rate",
      "status",
      "due_on",
      "number",
      "date",
      "contact_phone",
      "note",
    ],
  },
});

/** Sevk (`orders.shipment`): goods that left for a customer, written whole by its own step. */
const SHIPMENT = defineRecord({
  id: "shipment",
  module: "orders",
  class: "main",
  channel: "orders.shipment",
  terms: { one: "shipment", many: "shipment.plural" },
  fields: {
    number: NUMBER,
    ...firm("Müşteri"),
    date: DATE,
    order_number: { kind: "text", label: "Sipariş", readOnly: true },
    order: {
      kind: "ref",
      label: "Sipariş",
      record: "customer_order",
      display: "number",
      table: "commercialdocument_document",
      readOnly: true,
    },
    dispatch_no: {
      kind: "text",
      label: "İrsaliye no",
      readOnly: true,
      search: true,
    },
    plate: { kind: "text", label: "Araç plakası", readOnly: true },
    driver: { kind: "text", label: "Şoför", readOnly: true },
    note: NOTE,
    line_count: LINE_COUNT,
    total: TOTAL,
    package_count: { kind: "integer", label: "Koli", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: SHIPMENT_STATUS_OPTIONS,
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "contact_name" },
      { field: "work", sortable: false },
      { field: "total", sortable: false },
      { field: "status", sortable: false },
      { field: "date" },
      { field: "number" },
      { field: "order_number", sortable: false },
      { field: "package_count", sortable: false },
      { field: "dispatch_no", sortable: false },
      { field: "plate", sortable: false },
      { field: "contact_phone", sortable: false },
    ],
    defaultSort: { field: "number", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "contact", label: "Müşteri", field: "contact", kind: "ref" },
      { id: "order", label: "Sipariş", field: "order", kind: "ref" },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
    ],
  },
  export: {
    columns: [
      "contact_name",
      "work",
      "total",
      "status",
      "date",
      "number",
      "order_number",
      "package_count",
      "dispatch_no",
      "plate",
      "contact_phone",
      "driver",
      "note",
    ],
  },
});

/** Mal kabul (`stock.receipt`): goods that came from a supplier, written whole by its own step. */
const RECEIPT = defineRecord({
  id: "receipt",
  module: "stock",
  class: "main",
  channel: "stock.receipt",
  terms: { one: "receipt", many: "receipt.plural" },
  fields: {
    number: NUMBER,
    ...firm("Tedarikçi"),
    date: DATE,
    order_number: { kind: "text", label: "Alış siparişi", readOnly: true },
    order: {
      kind: "ref",
      label: "Alış siparişi",
      record: "purchase_order",
      display: "number",
      table: "commercialdocument_document",
      readOnly: true,
    },
    dispatch_no: {
      kind: "text",
      label: "Tedarikçinin irsaliye no'su",
      readOnly: true,
      search: true,
    },
    total: TOTAL,
    note: NOTE,
    line_count: LINE_COUNT,
    status: {
      kind: "choice",
      label: "Durum",
      options: RECEIPT_STATUS_OPTIONS,
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "contact_name" },
      { field: "work", sortable: false },
      { field: "total", sortable: false },
      { field: "status", sortable: false },
      { field: "date" },
      { field: "number" },
      { field: "order_number", sortable: false },
      { field: "dispatch_no", sortable: false },
      { field: "contact_phone", sortable: false },
    ],
    defaultSort: { field: "number", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "contact", label: "Tedarikçi", field: "contact", kind: "ref" },
      { id: "order", label: "Alış siparişi", field: "order", kind: "ref" },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
    ],
  },
  export: {
    columns: [
      "contact_name",
      "work",
      "total",
      "status",
      "date",
      "number",
      "order_number",
      "dispatch_no",
      "contact_phone",
      "note",
    ],
  },
});

/** Tedarikçiye iade (`stock.return`): goods that went back to their supplier, each with a reason. */
const SUPPLIER_RETURN_PAPER = defineRecord({
  id: "supplier_return",
  module: "stock",
  class: "main",
  channel: "stock.return",
  terms: { one: "supplierReturn", many: "supplierReturn.plural" },
  fields: {
    number: NUMBER,
    ...firm("Tedarikçi"),
    date: DATE,
    dispatch_no: {
      kind: "text",
      label: "İrsaliye no",
      readOnly: true,
      search: true,
    },
    note: NOTE,
    line_count: LINE_COUNT,
    status: {
      kind: "choice",
      label: "Durum",
      options: SHIPMENT_STATUS_OPTIONS,
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "contact_name" },
      { field: "work", sortable: false },
      { field: "note", sortable: false },
      { field: "status", sortable: false },
      { field: "date" },
      { field: "number" },
      { field: "dispatch_no", sortable: false },
      { field: "contact_phone", sortable: false },
    ],
    defaultSort: { field: "number", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "contact", label: "Tedarikçi", field: "contact", kind: "ref" },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
    ],
  },
  export: {
    columns: [
      "contact_name",
      "work",
      "note",
      "status",
      "date",
      "number",
      "dispatch_no",
      "contact_phone",
    ],
  },
});

/** The papers the program numbers, and what each is called. */
const NUMBERED_PAPERS = Object.freeze([
  { value: "sales_order", label: "Müşteri siparişi" },
  { value: "purchase_order", label: "Alış siparişi" },
  { value: "sales_dispatch", label: "Sevk" },
  { value: "purchase_dispatch", label: "Mal kabul" },
  { value: "supplier_return", label: "Tedarikçiye iade" },
] as const);

/** No invoice is written here, so the package's mark for registered e-Fatura users is left out. */
const { prefix, name, document_type, is_default, is_active } = seriesFields({
  types: NUMBERED_PAPERS,
});

/** Belge serileri (`orders.series`): the letters each kind of paper is numbered under. */
const PAPER_SERIES = defineRecord({
  id: "series",
  module: "orders",
  class: "main",
  channel: "orders.series",
  terms: { one: "series", many: "series.plural" },
  fields: { prefix, name, document_type, is_default, is_active },
  title: "name",
  list: {
    columns: [
      { field: "prefix" },
      { field: "name" },
      { field: "document_type", sortable: false },
      { field: "is_default", sortable: false },
    ],
    defaultSort: { field: "prefix", direction: "asc" },
  },
  import: false,
  export: false,
  print: false,
});

export {
  CUSTOMER_ORDER,
  NUMBERED_PAPERS,
  PAPER_SERIES,
  PURCHASE_ORDER,
  RECEIPT,
  SHIPMENT,
  SUPPLIER_RETURN_PAPER,
};
