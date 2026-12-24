import { defineRecord } from "@handijitcom/engine-kit";

import {
  ACTION_STATUS_OPTIONS,
  CONTROL_KIND_OPTIONS,
  CONTROL_STAGE_OPTIONS,
  INSPECTION_RESULT_OPTIONS,
  NONCONFORMITY_DECISION_OPTIONS,
  NONCONFORMITY_ORIGIN_OPTIONS,
  NONCONFORMITY_STATUS_OPTIONS,
} from "../lists";

const PRODUCT = {
  kind: "ref",
  label: "Ürün",
  record: "product",
  display: "name",
  table: "product_product",
} as const;
const PRODUCT_NAME = {
  kind: "text",
  label: "Ürün adı",
  readOnly: true,
} as const;
const OF_ORDER = {
  kind: "ref",
  label: "Üretim emri",
  record: "work_order",
  display: "code",
  table: "mfg_work_order",
  readOnly: true,
} as const;
const LOT_FILTER = {
  id: "lot",
  label: "Lot",
  field: "lot",
  kind: "ref",
} as const;
const ORDER_FILTER = {
  id: "order",
  label: "Üretim emri",
  field: "order",
  kind: "ref",
} as const;
const LOT_NO = { kind: "text", label: "Lot", readOnly: true } as const;

/** Kontrol planı (`quality.plan`): what is looked at on a product, when, and what is let through. */
const CONTROL_PLAN = defineRecord({
  id: "control_plan",
  module: "quality",
  class: "main",
  channel: "quality.plan",
  terms: { one: "controlPlan", many: "controlPlan.plural" },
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
      maxLength: 80,
    },
    product: { ...PRODUCT, required: true },
    product_name: PRODUCT_NAME,
    stage: {
      kind: "choice",
      label: "Aşama",
      options: CONTROL_STAGE_OPTIONS,
      required: true,
      default: "incoming",
      help: "Giriş: mal kabulde. Üretim: operasyon başlayınca. Son: mamul girişinde.",
    },
    operation_name: {
      kind: "text",
      label: "Operasyon",
      maxLength: 60,
      visibleWhen: { field: "stage", is: "in_process" },
      help: "Reçetedeki operasyonun adı.",
    },
    sample_count: {
      kind: "integer",
      label: "Numune sayısı",
      required: true,
      default: 1,
      min: 1,
      max: 200,
    },
    points: {
      kind: "rows",
      label: "Özellikler",
      required: true,
      maxRows: 60,
      columns: {
        name: { kind: "text", label: "Özellik", required: true },
        kind: {
          kind: "choice",
          label: "Tür",
          options: CONTROL_KIND_OPTIONS,
          required: true,
        },
        unit: { kind: "text", label: "Birim" },
        lower_limit: { kind: "number", label: "Alt sınır", scale: "qty4" },
        upper_limit: { kind: "number", label: "Üst sınır", scale: "qty4" },
      },
    },
    point_count: { kind: "integer", label: "Özellik", readOnly: true },
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "product_name" },
      { field: "stage", sortable: false },
      { field: "point_count", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "stage", label: "Aşama", field: "stage", kind: "choice" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  rules: ({ operation_name: operation, points, stage }) => [
    ...(stage === "in_process" && (operation ?? "") === ""
      ? [{ field: "operation_name", message: "Operasyonun adını yazın." }]
      : []),
    ...points.flatMap(
      ({ kind, lower_limit: lower, name, upper_limit: upper }) => {
        if (kind !== "measure") return [];
        const from = lower ?? null;
        const to = upper ?? null;
        if (from === null && to === null)
          return [
            { field: "points", message: `${name}: alt ya da üst sınır yazın.` },
          ];
        return from !== null && to !== null && from > to
          ? [
              {
                field: "points",
                message: `${name}: alt sınır üst sınırdan büyük olamaz.`,
              },
            ]
          : [];
      }
    ),
  ],
});

/** Kontrol (`quality.inspection`): a plan's points measured once; it never changes afterwards. */
const INSPECTION = defineRecord({
  id: "inspection",
  module: "quality",
  class: "main",
  channel: "quality.inspection",
  terms: { one: "inspection", many: "inspection.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    plan_name: { kind: "text", label: "Kontrol planı", readOnly: true },
    product: { ...PRODUCT, readOnly: true },
    product_name: PRODUCT_NAME,
    lot: {
      kind: "ref",
      label: "Lot",
      record: "lot",
      display: "lot_no",
      table: "stock_lot",
      readOnly: true,
    },
    lot_no: LOT_NO,
    stage: {
      kind: "choice",
      label: "Aşama",
      options: CONTROL_STAGE_OPTIONS,
      readOnly: true,
    },
    paper: { kind: "text", label: "Belge", readOnly: true },
    order: OF_ORDER,
    receipt: {
      kind: "ref",
      label: "Mal kabul",
      record: "receipt",
      display: "number",
      table: "commercialdocument_document",
      readOnly: true,
    },
    nonconformity: {
      kind: "ref",
      label: "Uygunsuzluk",
      record: "nonconformity",
      display: "code",
      table: "mfg_nonconformity",
      readOnly: true,
    },
    opened_at: { kind: "instant", label: "Açıldı", readOnly: true },
    completed_at: { kind: "instant", label: "Tamamlandı", readOnly: true },
    inspector_name: { kind: "text", label: "Kontrol eden", readOnly: true },
    result: {
      kind: "choice",
      label: "Sonuç",
      options: INSPECTION_RESULT_OPTIONS,
      readOnly: true,
    },
    note: { kind: "text", label: "Not", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "code" },
      { field: "product_name" },
      { field: "lot_no", sortable: false },
      { field: "stage", sortable: false },
      { field: "opened_at" },
      { field: "result", sortable: false },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [
      { id: "result", label: "Sonuç", field: "result", kind: "choice" },
      { id: "stage", label: "Aşama", field: "stage", kind: "choice" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
      LOT_FILTER,
      ORDER_FILTER,
    ],
  },
  export: {
    columns: [
      "code",
      "product_name",
      "lot_no",
      "stage",
      "paper",
      "opened_at",
      "completed_at",
      "inspector_name",
      "result",
      "note",
    ],
  },
});

/** Uygunsuzluk (`quality.nonconformity`): goods that are not right, and what was decided. */
const NONCONFORMITY = defineRecord({
  id: "nonconformity",
  module: "quality",
  class: "main",
  channel: "quality.nonconformity",
  terms: { one: "nonconformity", many: "nonconformity.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    origin: {
      kind: "choice",
      label: "Nereden çıktı",
      options: NONCONFORMITY_ORIGIN_OPTIONS,
      required: true,
    },
    product: { ...PRODUCT, required: true },
    product_name: PRODUCT_NAME,
    lot: {
      kind: "ref",
      label: "Lot",
      record: "lot",
      display: "lot_no",
      table: "stock_lot",
    },
    lot_no: LOT_NO,
    quantity: {
      kind: "number",
      label: "Miktar",
      scale: "qty4",
      required: true,
      min: 1,
    },
    unit: { kind: "text", label: "Birim", readOnly: true },
    contact: {
      kind: "ref",
      label: "Tedarikçi ya da müşteri",
      record: "contact",
      display: "name",
      table: "party_contact",
    },
    contact_name: { kind: "text", label: "Firma", readOnly: true },
    description: {
      kind: "text",
      label: "Açıklama",
      required: true,
      multiline: true,
      search: true,
      maxLength: 1_000,
    },
    work_order: { kind: "text", label: "Üretim emri", readOnly: true },
    order: OF_ORDER,
    inspection: { kind: "text", label: "Kontrol", readOnly: true },
    decision: {
      kind: "choice",
      label: "Karar",
      options: NONCONFORMITY_DECISION_OPTIONS,
      readOnly: true,
    },
    decision_note: { kind: "text", label: "Karar notu", readOnly: true },
    decided_at: { kind: "instant", label: "Karar günü", readOnly: true },
    paper: { kind: "text", label: "İade sevki", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: NONCONFORMITY_STATUS_OPTIONS,
      readOnly: true,
    },
    opened_at: { kind: "instant", label: "Açıldı", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "code" },
      { field: "opened_at" },
      { field: "product_name" },
      { field: "lot_no", sortable: false },
      { field: "quantity", sortable: false },
      { field: "origin", sortable: false },
      { field: "decision", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "origin", label: "Nereden çıktı", field: "origin", kind: "choice" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
      LOT_FILTER,
      ORDER_FILTER,
    ],
  },
  export: {
    columns: [
      "code",
      "opened_at",
      "origin",
      "product_name",
      "lot_no",
      "quantity",
      "unit",
      "contact_name",
      "description",
      "decision",
      "decision_note",
      "status",
    ],
  },
});

/** Düzeltici faaliyet (`quality.action`): why it happened and what keeps it from happening again. */
const CORRECTIVE_ACTION = defineRecord({
  id: "corrective_action",
  module: "quality",
  class: "main",
  channel: "quality.action",
  terms: { one: "correctiveAction", many: "correctiveAction.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    subject: {
      kind: "text",
      label: "Konu",
      required: true,
      search: true,
      maxLength: 200,
    },
    nonconformity: {
      kind: "ref",
      label: "Uygunsuzluk",
      record: "nonconformity",
      display: "code",
      table: "mfg_nonconformity",
    },
    nonconformity_code: { kind: "text", label: "Uygunsuzluk", readOnly: true },
    cause: { kind: "text", label: "Neden", multiline: true, maxLength: 2_000 },
    action: {
      kind: "text",
      label: "Faaliyet",
      multiline: true,
      maxLength: 2_000,
    },
    owner: {
      kind: "ref",
      label: "Sorumlu",
      record: "employee",
      display: "name",
      table: "employee_staff",
      required: true,
    },
    owner_name: { kind: "text", label: "Sorumlu adı", readOnly: true },
    due_on: { kind: "date", label: "Son gün", required: true },
    done_on: { kind: "date", label: "Tamamlandı", readOnly: true },
    checked_on: { kind: "date", label: "Etkinlik kontrolü", readOnly: true },
    check_note: { kind: "text", label: "Kontrol notu", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: ACTION_STATUS_OPTIONS,
      readOnly: true,
    },
    is_late: { kind: "boolean", label: "Son günü geçti", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "code" },
      { field: "subject", sortable: false },
      { field: "owner_name", sortable: false },
      { field: "due_on" },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "code", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "late", label: "Geciken", field: "is_late", kind: "boolean" },
      { id: "owner", label: "Sorumlu", field: "owner", kind: "ref" },
      {
        id: "nonconformity",
        label: "Uygunsuzluk",
        field: "nonconformity",
        kind: "ref",
      },
    ],
  },
});

export { CONTROL_PLAN, CORRECTIVE_ACTION, INSPECTION, NONCONFORMITY };
