import { defineRecord } from "@handijitcom/engine-kit";

import { UNIT_OPTIONS } from "./catalog";

/** İş istasyonu (`bom.workcenter`): where an operation runs, and what an hour of it costs. */
const WORKCENTER = defineRecord({
  id: "workcenter",
  module: "bom",
  class: "main",
  channel: "bom.workcenter",
  terms: { one: "workcenter", many: "workcenter.plural" },
  fields: {
    code: {
      kind: "code",
      label: "Kod",
      search: true,
      help: "Boş bırakılırsa program verir.",
    },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 60,
    },
    hourly_rate: {
      kind: "number",
      label: "Saat ücreti (makine ve işçilik)",
      scale: "kurus",
      required: true,
      default: 0,
      min: 0,
    },
    daily_minutes: {
      kind: "integer",
      label: "Günlük çalışma (dakika)",
      required: true,
      default: 480,
      min: 1,
      max: 1_440,
    },
    is_outsource: {
      kind: "boolean",
      label: "Fason",
      help: "İş dışarıda yapılıyorsa işaretleyin.",
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    waiting: { kind: "integer", label: "Bekleyen iş", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "hourly_rate" },
      { field: "waiting", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: {
    key: "code",
    headers: {
      name: ["İstasyon", "İstasyon adı", "Makine"],
      hourly_rate: ["Saat ücreti", "Ücret"],
      daily_minutes: ["Günlük dakika"],
    },
  },
  export: {
    columns: [
      "code",
      "name",
      "hourly_rate",
      "daily_minutes",
      "is_outsource",
      "active",
    ],
  },
});

/** What a revision is on the day it is looked at (domain-manufacturing's states). */
const RECIPE_STATE_OPTIONS = Object.freeze([
  { value: "draft", label: "Taslak" },
  { value: "scheduled", label: "İleri tarihli" },
  { value: "current", label: "Yürürlükte" },
  { value: "old", label: "Eski" },
] as const);

/** Reçete (`bom.bom`): one revision, with its components and its operations in order. */
const RECIPE = defineRecord({
  id: "recipe",
  module: "bom",
  class: "main",
  channel: "bom.bom",
  terms: { one: "recipe", many: "recipe.plural" },
  fields: {
    product: {
      kind: "ref",
      label: "Ürün",
      record: "product",
      display: "name",
      table: "product_product",
      required: true,
    },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    revision: { kind: "integer", label: "Sürüm", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      options: RECIPE_STATE_OPTIONS,
      readOnly: true,
    },
    valid_from: { kind: "date", label: "Yürürlük", required: true },
    output_quantity: {
      kind: "number",
      label: "Reçetenin verdiği miktar",
      scale: "qty4",
      required: true,
      default: 10_000,
      min: 1,
    },
    components: {
      kind: "rows",
      label: "Bileşenler",
      required: true,
      maxRows: 500,
      columns: {
        product: {
          kind: "ref",
          label: "Bileşen",
          record: "product",
          display: "name",
          table: "product_product",
          required: true,
        },
        quantity: {
          kind: "number",
          label: "Miktar",
          scale: "qty4",
          required: true,
          min: 1,
        },
        unit: { kind: "choice", label: "Birim", options: UNIT_OPTIONS },
        scrap: {
          kind: "number",
          label: "Fire (%)",
          scale: "pct2",
          min: 0,
          max: 10_000,
        },
        operation: {
          kind: "integer",
          label: "Kullanıldığı operasyon",
          min: 1,
          max: 100,
        },
      },
    },
    operations: {
      kind: "rows",
      label: "Operasyonlar",
      maxRows: 100,
      columns: {
        name: { kind: "text", label: "Operasyon", required: true },
        workcenter: {
          kind: "ref",
          label: "İstasyon",
          record: "workcenter",
          display: "name",
          table: "mfg_workcenter",
          required: true,
        },
        setup_minutes: { kind: "integer", label: "Hazırlık (dk)", min: 0 },
        unit_seconds: { kind: "integer", label: "Birim süre (sn)", min: 0 },
      },
    },
    component_count: { kind: "integer", label: "Bileşen", readOnly: true },
    operation_count: { kind: "integer", label: "Operasyon", readOnly: true },
    is_used: { kind: "boolean", label: "Emirde kullanıldı", readOnly: true },
  },
  title: "product_name",
  list: {
    columns: [
      { field: "product_name" },
      { field: "revision", sortable: false },
      { field: "state", sortable: false },
      { field: "valid_from", sortable: false },
      { field: "component_count", sortable: false },
      { field: "operation_count", sortable: false },
    ],
    defaultSort: { field: "product_name", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
    ],
  },
});

export { RECIPE, RECIPE_STATE_OPTIONS, WORKCENTER };
