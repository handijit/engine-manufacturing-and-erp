import { defineRecord } from "@handijitcom/engine-kit";

import { WORK_ORDER_STATUS_OPTIONS } from "../lists";

/**
 * Üretim emri (`workorders.order`): what is to be made, by when, for whom. Its state moves
 * by its own steps only; its materials and operations are copied from the recipe as it starts.
 */
const WORK_ORDER = defineRecord({
  id: "work_order",
  module: "workorders",
  class: "main",
  channel: "workorders.order",
  terms: { one: "workOrder", many: "workOrder.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    product: {
      kind: "ref",
      label: "Ürün",
      record: "product",
      display: "name",
      table: "product_product",
      required: true,
    },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    planned_qty: {
      kind: "number",
      label: "Miktar",
      scale: "qty4",
      required: true,
      min: 1,
    },
    due_on: { kind: "date", label: "Termin" },
    priority: {
      kind: "integer",
      label: "Öncelik",
      default: 0,
      min: 0,
      max: 9,
      help: "Büyük sayı iş sırasında öne geçer.",
    },
    warehouse: {
      kind: "ref",
      label: "Gireceği depo",
      record: "warehouse",
      display: "name",
      table: "stock_warehouse",
      help: "Boş bırakılırsa ürünün deposu kullanılır.",
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    status: {
      kind: "choice",
      label: "Durum",
      options: WORK_ORDER_STATUS_OPTIONS,
      readOnly: true,
    },
    good_qty: {
      kind: "number",
      label: "Sağlam",
      scale: "qty4",
      readOnly: true,
    },
    scrap_qty: {
      kind: "number",
      label: "Fire",
      scale: "qty4",
      readOnly: true,
    },
    left_qty: {
      kind: "number",
      label: "Kalan",
      scale: "qty4",
      readOnly: true,
    },
    contact_name: { kind: "text", label: "Müşteri", readOnly: true },
    revision: { kind: "integer", label: "Reçete sürümü", readOnly: true },
    workcenter: {
      kind: "ref",
      label: "Sıradaki istasyon",
      record: "workcenter",
      display: "name",
      table: "mfg_workcenter",
      readOnly: true,
    },
    order_number: { kind: "text", label: "Sipariş", readOnly: true },
    lot_no: { kind: "text", label: "Lot", readOnly: true },
    release_note: {
      kind: "text",
      label: "Eksikle başlama nedeni",
      readOnly: true,
    },
    is_late: { kind: "boolean", label: "Termini geçti", readOnly: true },
    is_short: { kind: "boolean", label: "Malzemesi eksik", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "product_name" },
      { field: "contact_name", sortable: false },
      { field: "planned_qty", sortable: false },
      { field: "good_qty", sortable: false },
      { field: "left_qty", sortable: false },
      { field: "scrap_qty", sortable: false },
      { field: "status", sortable: false },
      { field: "due_on" },
      { field: "code" },
      { field: "order_number", sortable: false },
      { field: "lot_no", sortable: false },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
      {
        id: "workcenter",
        label: "İstasyon",
        field: "workcenter",
        kind: "ref",
      },
      {
        id: "due",
        label: "Termin",
        field: "due_on",
        kind: "date-range",
      },
      {
        id: "late",
        label: "Termini geçen",
        field: "is_late",
        kind: "boolean",
      },
      {
        id: "short",
        label: "Malzemesi eksik",
        field: "is_short",
        kind: "boolean",
      },
    ],
  },
  import: {
    headers: {
      product: ["Ürün", "Ürün adı", "Ürün kodu", "Mamul"],
      planned_qty: ["Miktar", "Adet", "Planlanan"],
      due_on: ["Termin", "Teslim tarihi"],
    },
  },
  export: {
    columns: [
      "product_name",
      "contact_name",
      "planned_qty",
      "good_qty",
      "left_qty",
      "scrap_qty",
      "status",
      "due_on",
      "code",
      "order_number",
      "lot_no",
      "note",
    ],
  },
});

export { WORK_ORDER };
