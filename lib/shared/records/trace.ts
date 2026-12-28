import { defineRecord } from "@handijitcom/engine-kit";

import {
  OUTSOURCE_STATUS_OPTIONS,
  PACKAGE_KIND_OPTIONS,
  PACKAGE_STATUS_OPTIONS,
} from "../lists";

/** The states a lot shows; `empty` is one with nothing left of it, whatever its state. */
const LOT_LIST_STATE_OPTIONS = Object.freeze([
  { value: "quarantine", label: "Karantina" },
  { value: "released", label: "Serbest" },
  { value: "blocked", label: "Bloke" },
  { value: "empty", label: "Tükendi" },
] as const);

/** Lot (`stock.lot`): made by a receipt or a work order; its state changes by its own step. */
const LOT = defineRecord({
  id: "lot",
  module: "stock",
  class: "main",
  channel: "stock.lot",
  terms: { one: "lot", many: "lot.plural" },
  fields: {
    lot_no: { kind: "code", label: "Lot no", readOnly: true, search: true },
    product: {
      kind: "ref",
      label: "Ürün",
      record: "product",
      display: "name",
      table: "product_product",
      readOnly: true,
    },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    quantity: {
      kind: "number",
      label: "Kalan",
      scale: "qty4",
      readOnly: true,
    },
    unit: { kind: "text", label: "Birim", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      options: LOT_LIST_STATE_OPTIONS,
      readOnly: true,
    },
    came_on: { kind: "date", label: "Stoğa giriş", readOnly: true },
    produced_on: { kind: "date", label: "Üretim", readOnly: true },
    expires_on: { kind: "date", label: "Tüketim tarihi", readOnly: true },
    supplier: {
      kind: "ref",
      label: "Tedarikçi",
      record: "contact",
      display: "name",
      table: "party_contact",
      readOnly: true,
    },
    supplier_name: { kind: "text", label: "Tedarikçi", readOnly: true },
    order: {
      kind: "ref",
      label: "Üretim emri",
      record: "work_order",
      display: "code",
      table: "mfg_work_order",
      readOnly: true,
    },
    work_order: { kind: "text", label: "Üretim emri", readOnly: true },
    is_expired: { kind: "boolean", label: "Tarihi geçti", readOnly: true },
  },
  title: "lot_no",
  list: {
    columns: [
      { field: "lot_no" },
      { field: "product_name" },
      { field: "quantity", sortable: false },
      { field: "state", sortable: false },
      { field: "came_on" },
      { field: "expires_on" },
    ],
    defaultSort: { field: "came_on", direction: "desc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
      {
        id: "expires",
        label: "Tüketim tarihi",
        field: "expires_on",
        kind: "date-range",
      },
      {
        id: "expired",
        label: "Tarihi geçen",
        field: "is_expired",
        kind: "boolean",
      },
    ],
  },
  export: {
    columns: [
      "lot_no",
      "product_name",
      "quantity",
      "unit",
      "state",
      "came_on",
      "produced_on",
      "expires_on",
      "supplier_name",
    ],
  },
});

/** Koli (`trace.package`): a box or a pallet, filled by scanning, that ships with its contents. */
const PACKAGE = defineRecord({
  id: "package",
  module: "trace",
  class: "main",
  channel: "trace.package",
  terms: { one: "package", many: "package.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    kind: {
      kind: "choice",
      label: "Tür",
      options: PACKAGE_KIND_OPTIONS,
      required: true,
      default: "box",
    },
    parent: {
      kind: "ref",
      label: "Üzerinde olduğu palet",
      record: "package",
      display: "code",
      table: "mfg_package",
    },
    contents: { kind: "text", label: "İçerik", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: PACKAGE_STATUS_OPTIONS,
      readOnly: true,
    },
    shipment_number: { kind: "text", label: "Sevk", readOnly: true },
    contact_name: { kind: "text", label: "Müşteri", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "code" },
      { field: "kind", sortable: false },
      { field: "contents", sortable: false },
      { field: "status", sortable: false },
      { field: "shipment_number", sortable: false },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
    ],
  },
});

/** Geri çağırma (`trace.recall`): one lot and everything it went into. */
const RECALL = defineRecord({
  id: "recall",
  module: "trace",
  class: "main",
  channel: "trace.recall",
  terms: { one: "recall", many: "recall.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    lot: {
      kind: "ref",
      label: "Çıktığı lot",
      record: "lot",
      display: "lot_no",
      table: "stock_lot",
      readOnly: true,
    },
    lot_no: { kind: "text", label: "Lot no", readOnly: true },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    reason: { kind: "text", label: "Neden", readOnly: true, search: true },
    opened_at: { kind: "instant", label: "Açılış", readOnly: true },
    closed_at: { kind: "instant", label: "Kapanış", readOnly: true },
    resolution: { kind: "text", label: "Çözüm", readOnly: true },
    is_open: { kind: "boolean", label: "Açık", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "code" },
      { field: "lot_no", sortable: false },
      { field: "product_name", sortable: false },
      { field: "reason", sortable: false },
      { field: "opened_at", sortable: false },
      { field: "is_open", sortable: false },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [{ id: "open", label: "Açık", field: "is_open", kind: "boolean" }],
  },
});

/** Fason iş (`outsourcing.job`): what of an operation is at a firm, and when it is due back. */
const OUTSOURCE_JOB = defineRecord({
  id: "outsource_job",
  module: "outsourcing",
  class: "main",
  channel: "outsourcing.job",
  terms: { one: "outsourceJob", many: "outsourceJob.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    vendor_name: { kind: "text", label: "Firma", readOnly: true },
    order_code: { kind: "text", label: "Üretim emri", readOnly: true },
    operation_name: { kind: "text", label: "Operasyon", readOnly: true },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    sent_qty: {
      kind: "number",
      label: "Gönderilen",
      scale: "qty4",
      readOnly: true,
    },
    good_qty: {
      kind: "number",
      label: "Sağlam dönen",
      scale: "qty4",
      readOnly: true,
    },
    scrap_qty: {
      kind: "number",
      label: "Fire dönen",
      scale: "qty4",
      readOnly: true,
    },
    sent_on: { kind: "date", label: "Gönderim", readOnly: true },
    expected_on: { kind: "date", label: "Beklenen", readOnly: true },
    returned_on: { kind: "date", label: "Son dönüş", readOnly: true },
    unit_price: {
      kind: "number",
      label: "Birim fiyat (KDV hariç)",
      scale: "kurus",
      readOnly: true,
    },
    amount: {
      kind: "number",
      label: "Tutar (KDV hariç)",
      scale: "kurus",
      readOnly: true,
    },
    dispatch_no: {
      kind: "text",
      label: "İrsaliye no",
      readOnly: true,
      search: true,
    },
    note: { kind: "text", label: "Not", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: OUTSOURCE_STATUS_OPTIONS,
      readOnly: true,
    },
    is_late: { kind: "boolean", label: "Gecikti", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "vendor_name", sortable: false },
      { field: "product_name", sortable: false },
      { field: "operation_name", sortable: false },
      { field: "sent_qty", sortable: false },
      { field: "good_qty", sortable: false },
      { field: "scrap_qty", sortable: false },
      { field: "amount", sortable: false },
      { field: "status", sortable: false },
      { field: "expected_on" },
      { field: "sent_on", sortable: false },
      { field: "returned_on", sortable: false },
      { field: "order_code", sortable: false },
      { field: "dispatch_no", sortable: false },
      { field: "code" },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "late", label: "Geciken", field: "is_late", kind: "boolean" },
    ],
  },
  export: {
    columns: [
      "vendor_name",
      "product_name",
      "operation_name",
      "sent_qty",
      "good_qty",
      "scrap_qty",
      "amount",
      "status",
      "expected_on",
      "sent_on",
      "returned_on",
      "order_code",
      "dispatch_no",
      "code",
      "note",
    ],
  },
});

export { LOT, LOT_LIST_STATE_OPTIONS, OUTSOURCE_JOB, PACKAGE, RECALL };
