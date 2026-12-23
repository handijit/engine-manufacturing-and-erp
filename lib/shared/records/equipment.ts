import { defineRecord } from "@handijitcom/engine-kit";

import {
  EQUIPMENT_KIND_OPTIONS,
  EQUIPMENT_STATE_OPTIONS,
  PLAN_INTERVAL_OPTIONS,
} from "../lists";

/** Makine ya da kalıp (`equipment.equipment`): what wears, where it stands and when it is served. */
const EQUIPMENT = defineRecord({
  id: "equipment",
  module: "equipment",
  class: "main",
  channel: "equipment.equipment",
  terms: { one: "equipment", many: "equipment.plural" },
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
    kind: {
      kind: "choice",
      label: "Tür",
      options: EQUIPMENT_KIND_OPTIONS,
      required: true,
      default: "machine",
    },
    workcenter: {
      kind: "ref",
      label: "İş istasyonu",
      record: "workcenter",
      display: "name",
      table: "mfg_workcenter",
      help: "Rafta duran kalıpta boş bırakın.",
    },
    workcenter_name: { kind: "text", label: "İstasyon", readOnly: true },
    cavities: {
      kind: "integer",
      label: "Göz sayısı",
      required: true,
      default: 1,
      min: 1,
      max: 1_000,
      visibleWhen: { field: "kind", is: "mould" },
    },
    opening_meter: {
      kind: "integer",
      label: "Başlangıç sayacı",
      required: true,
      default: 0,
      min: 0,
      max: 1_000_000_000,
      help: "Makinede çalışma saati, kalıpta baskı sayısı.",
    },
    meter: { kind: "integer", label: "Sayaç", readOnly: true },
    in_service_on: { kind: "date", label: "Hizmete giriş" },
    plans: {
      kind: "rows",
      label: "Bakım planları",
      maxRows: 30,
      columns: {
        name: { kind: "text", label: "Bakım", required: true },
        interval: { kind: "integer", label: "Aralık", min: 1, max: 999 },
        interval_unit: {
          kind: "choice",
          label: "Gün ya da ay",
          options: PLAN_INTERVAL_OPTIONS,
        },
        meter_every: { kind: "integer", label: "Sayaç aralığı", min: 1 },
        start_on: { kind: "date", label: "Son yapıldığı gün" },
        start_meter: {
          kind: "integer",
          label: "Son yapıldığı sayaç",
          min: 0,
        },
        reminder_days: {
          kind: "integer",
          label: "Kaç gün önce uyarılsın",
          min: 0,
          max: 365,
        },
      },
    },
    next_on: { kind: "date", label: "Sıradaki bakım", readOnly: true },
    next_meter: {
      kind: "integer",
      label: "Sıradaki bakım (sayaç)",
      readOnly: true,
    },
    state: {
      kind: "choice",
      label: "Durum",
      options: EQUIPMENT_STATE_OPTIONS,
      readOnly: true,
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "workcenter_name", sortable: false },
      { field: "meter", sortable: false },
      { field: "next_on", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      {
        id: "workcenter",
        label: "İş istasyonu",
        field: "workcenter",
        kind: "ref",
      },
    ],
  },
  import: {
    key: "code",
    headers: {
      name: ["Makine", "Kalıp", "Makine adı"],
      cavities: ["Göz"],
      opening_meter: ["Sayaç", "Çalışma saati", "Baskı"],
    },
  },
  export: {
    columns: [
      "code",
      "name",
      "kind",
      "workcenter_name",
      "cavities",
      "meter",
      "in_service_on",
      "next_on",
      "next_meter",
      "state",
      "note",
    ],
  },
  rules: ({ kind, plans, workcenter }) => [
    ...(kind === "machine" && (workcenter ?? "") === ""
      ? [{ field: "workcenter", message: "Makinenin istasyonunu seçin." }]
      : []),
    ...plans.flatMap(({ interval, interval_unit: unit, meter_every, name }) => {
      const isDated = (interval ?? 0) > 0;
      if (!isDated && (meter_every ?? 0) === 0)
        return [
          {
            field: "plans",
            message: `${name}: gün, ay ya da sayaç aralığı yazın.`,
          },
        ];
      return isDated && (unit ?? "") === ""
        ? [{ field: "plans", message: `${name}: aralık gün mü ay mı, seçin.` }]
        : [];
    }),
  ],
});

/** Arıza (`equipment.breakdown`): what broke, when, and what put it right. */
const BREAKDOWN = defineRecord({
  id: "breakdown",
  module: "equipment",
  class: "main",
  channel: "equipment.breakdown",
  terms: { one: "breakdown", many: "breakdown.plural" },
  fields: {
    code: { kind: "code", label: "No", readOnly: true, search: true },
    equipment: {
      kind: "ref",
      label: "Makine ya da kalıp",
      record: "equipment",
      display: "name",
      table: "mfg_equipment",
      required: true,
    },
    equipment_name: { kind: "text", label: "Makine", readOnly: true },
    workcenter_name: { kind: "text", label: "İstasyon", readOnly: true },
    reported_at: {
      kind: "instant",
      label: "Ne zaman",
      help: "Boş bırakılırsa şimdi.",
    },
    description: {
      kind: "text",
      label: "Ne oldu",
      required: true,
      multiline: true,
      search: true,
      maxLength: 1_000,
    },
    reported_by: {
      kind: "ref",
      label: "Bildiren",
      record: "employee",
      display: "name",
      table: "employee_staff",
    },
    fixed_at: { kind: "instant", label: "Giderildi", readOnly: true },
    work_done: { kind: "text", label: "Yapılan iş", readOnly: true },
    fixed_by: { kind: "text", label: "Yapan", readOnly: true },
    minutes: { kind: "integer", label: "Süre (dakika)", readOnly: true },
    is_open: { kind: "boolean", label: "Açık", readOnly: true },
  },
  title: "code",
  list: {
    columns: [
      { field: "code" },
      { field: "equipment_name", sortable: false },
      { field: "description", sortable: false },
      { field: "reported_at" },
      { field: "fixed_at", sortable: false },
      { field: "minutes", sortable: false },
    ],
    defaultSort: { field: "reported_at", direction: "desc" },
    filters: [
      { id: "open", label: "Açık", field: "is_open", kind: "boolean" },
      {
        id: "equipment",
        label: "Makine ya da kalıp",
        field: "equipment",
        kind: "ref",
      },
    ],
  },
  export: {
    columns: [
      "code",
      "equipment_name",
      "workcenter_name",
      "reported_at",
      "description",
      "fixed_at",
      "work_done",
      "fixed_by",
      "minutes",
    ],
  },
});

export { BREAKDOWN, EQUIPMENT };
