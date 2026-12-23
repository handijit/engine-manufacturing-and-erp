/** The closed lists of the tables and the words a user reads for them, one place for both. */

/** A value with the word a user reads for it. */
type Option<Value extends string = string> = {
  readonly value: Value;
  readonly label: string;
};

const options = <const Value extends string>(
  words: Readonly<Record<Value, string>>
): readonly Option<Value>[] =>
  Object.freeze(
    (Object.entries(words) as [Value, string][]).map(([value, label]) =>
      Object.freeze({ value, label })
    )
  );
const values = <Value extends string>(
  list: readonly Option<Value>[]
): readonly Value[] => Object.freeze(list.map(({ value }) => value));

/** Hammadde, yarı mamul, mamul and sarf: domain-product's four shipped top groups. */
const PRODUCT_TYPE_OPTIONS = options({
  raw: "Hammadde",
  semi: "Yarı mamul",
  finished: "Mamul",
  consumable: "Sarf",
});

/**
 * The warehouses the program itself uses, as a new file has them. `KARANTINA` is the stock
 * package's own virtual warehouse, which no goods stand in here: a lot waits by its state.
 */
const WAREHOUSE_ROLES = Object.freeze({
  raw: { code: "HAMMADDE", name: "Hammadde" },
  semi: { code: "URETIM", name: "Üretim" },
  finished: { code: "MAMUL", name: "Mamul" },
  quarantine: { code: "KRNT", name: "Karantina" },
});

const WORK_ORDER_STATUS_OPTIONS = options({
  draft: "Taslak",
  released: "Serbest",
  in_progress: "Üretimde",
  completed: "Tamamlandı",
  closed: "Kapalı",
  cancelled: "İptal",
});
const WORK_ORDER_STATUSES = values(WORK_ORDER_STATUS_OPTIONS);

/** Where a customer's order stands: worked out from its lines, its work orders and the stock. */
const CUSTOMER_ORDER_STATUS_OPTIONS = options({
  draft: "Taslak",
  open: "Açık",
  in_production: "Üretimde",
  ready: "Sevke hazır",
  shipped: "Sevk edildi",
  closed: "Kapatıldı",
  cancelled: "İptal",
});
/** Where an order given to a supplier stands. */
const PURCHASE_ORDER_STATUS_OPTIONS = options({
  draft: "Taslak",
  waiting: "Bekleniyor",
  partly: "Kısmen geldi",
  received: "Geldi",
  closed: "Kapatıldı",
  cancelled: "İptal",
});
const SHIPMENT_STATUS_OPTIONS = options({
  posted: "Sevk edildi",
  cancelled: "İptal",
});
const RECEIPT_STATUS_OPTIONS = options({
  posted: "Kabul edildi",
  cancelled: "İptal",
});

/** Why goods are destroyed or thrown away (engine document 3.4/14: apart from the returns). */
const DISPOSAL_REASON_OPTIONS = options({
  use_by: "Son tüketim tarihi geçti",
  best_before: "Tavsiye edilen tüketim tarihi geçti",
  damaged: "Hasarlı",
  quality: "Kaliteye uygun değil",
  lost: "Kayıp",
  other: "Diğer",
});
const DISPOSAL_REASONS = values(DISPOSAL_REASON_OPTIONS);
/** Why goods go back to their supplier. */
const RETURN_REASON_OPTIONS = options({
  use_by: "Son tüketim tarihi geçti",
  best_before: "Tavsiye edilen tüketim tarihi geçti",
  damaged: "Hasarlı geldi",
  quality: "Kaliteye uygun değil",
  wrong: "Yanlış mal geldi",
  surplus: "Fazla geldi",
  other: "Diğer",
});
const RETURN_REASONS = values(RETURN_REASON_OPTIONS);

const POSTING_KIND_OPTIONS = options({
  issue: "Malzeme çekme",
  output: "Mamul girişi",
});
const POSTING_KINDS = values(POSTING_KIND_OPTIONS);

const OPERATION_STATUS_OPTIONS = options({
  waiting: "Bekliyor",
  ready: "Hazır",
  running: "Çalışıyor",
  paused: "Duraklatıldı",
  done: "Bitti",
  outsourced: "Fasonda",
});
const OPERATION_STATUSES = values(OPERATION_STATUS_OPTIONS);

const OPERATION_EVENT_OPTIONS = options({
  start: "Başladı",
  pause: "Duraklatıldı",
  resume: "Devam etti",
  finish: "Bitti",
  good: "Sağlam",
  scrap: "Fire",
  down_start: "Duruş başladı",
  down_end: "Duruş bitti",
});
const OPERATION_EVENTS = values(OPERATION_EVENT_OPTIONS);

const EVENT_SOURCE_OPTIONS = options({
  scan: "Okutma",
  screen: "Ekran",
  outsource: "Fason",
});
const EVENT_SOURCES = values(EVENT_SOURCE_OPTIONS);

const REASON_KIND_OPTIONS = options({ downtime: "Duruş", scrap: "Fire" });
const REASON_KINDS = values(REASON_KIND_OPTIONS);

/** The reasons a new file has; their codes are read from the workshop's cards. */
const FIRST_REASONS = Object.freeze([
  { kind: "downtime", code: "D1", name: "Arıza", planned: 0 },
  { kind: "downtime", code: "D2", name: "Malzeme yok", planned: 0 },
  { kind: "downtime", code: "D3", name: "Ayar", planned: 0 },
  { kind: "downtime", code: "D4", name: "Personel yok", planned: 0 },
  { kind: "downtime", code: "D5", name: "Planlı mola", planned: 1 },
  { kind: "scrap", code: "F1", name: "Ölçü hatası", planned: 0 },
  { kind: "scrap", code: "F2", name: "Yüzey hatası", planned: 0 },
  { kind: "scrap", code: "F3", name: "Ayar firesi", planned: 0 },
  { kind: "scrap", code: "F4", name: "Malzeme hatası", planned: 0 },
] as const);

/** The states a lot is given by hand or by a control (domain-stock knows more). */
const LOT_STATE_OPTIONS = options({
  quarantine: "Karantina",
  released: "Serbest",
  blocked: "Bloke",
});
const LOT_STATES = values(LOT_STATE_OPTIONS);

/** What moved the stock, as a list of movements says it. */
const MOVEMENT_KIND_OPTIONS = options({
  opening: "Açılış",
  receipt: "Mal kabul",
  issue: "Sevk",
  production_issue: "Üretime çekiş",
  production_output: "Mamul girişi",
  purchase_return: "Tedarikçiye iade",
  scrap: "İmha",
  count_surplus: "Sayım fazlası",
  count_shortage: "Sayım eksiği",
});

const PACKAGE_KIND_OPTIONS = options({ box: "Koli", pallet: "Palet" });
const PACKAGE_KINDS = values(PACKAGE_KIND_OPTIONS);
const PACKAGE_STATUS_OPTIONS = options({
  open: "Açık",
  closed: "Kapalı",
  shipped: "Sevk edildi",
});
const PACKAGE_STATUSES = values(PACKAGE_STATUS_OPTIONS);

const OUTSOURCE_STATUS_OPTIONS = options({
  sent: "Gönderildi",
  partly_returned: "Kısmen döndü",
  returned: "Döndü",
  cancelled: "İptal",
});
const OUTSOURCE_STATUSES = values(OUTSOURCE_STATUS_OPTIONS);

const CONTROL_STAGE_OPTIONS = options({
  incoming: "Giriş",
  in_process: "Üretim",
  final: "Son",
});
const CONTROL_STAGES = values(CONTROL_STAGE_OPTIONS);
const CONTROL_KIND_OPTIONS = options({
  measure: "Ölçü",
  attribute: "Uygun / uygun değil",
});
const CONTROL_KINDS = values(CONTROL_KIND_OPTIONS);
const INSPECTION_RESULT_OPTIONS = options({
  pending: "Bekliyor",
  passed: "Geçti",
  failed: "Kaldı",
});
const INSPECTION_RESULTS = values(INSPECTION_RESULT_OPTIONS);

const NONCONFORMITY_ORIGIN_OPTIONS = options({
  supplier: "Tedarikçi",
  production: "Üretim",
  final: "Son kontrol",
  customer: "Müşteri",
});
const NONCONFORMITY_ORIGINS = values(NONCONFORMITY_ORIGIN_OPTIONS);
const NONCONFORMITY_DECISION_OPTIONS = options({
  accept: "Kabul",
  rework: "Yeniden işle",
  scrap: "Hurda",
  return_to_supplier: "Tedarikçiye dönüş",
});
const NONCONFORMITY_DECISIONS = values(NONCONFORMITY_DECISION_OPTIONS);
const NONCONFORMITY_STATUS_OPTIONS = options({
  open: "Karar bekliyor",
  decided: "Yeniden işleniyor",
  closed: "Kapandı",
});
const NONCONFORMITY_STATUSES = values(NONCONFORMITY_STATUS_OPTIONS);

const ACTION_STATUS_OPTIONS = options({
  open: "Açık",
  done: "Etkinlik kontrolü bekliyor",
  closed: "Kapandı",
});
const ACTION_STATUSES = values(ACTION_STATUS_OPTIONS);

const EQUIPMENT_KIND_OPTIONS = options({ machine: "Makine", mould: "Kalıp" });
const EQUIPMENT_KINDS = values(EQUIPMENT_KIND_OPTIONS);
/** What a machine or a mould shows: a fault before a service that is due, both before the rest. */
const EQUIPMENT_STATE_OPTIONS = options({
  faulty: "Arızalı",
  due: "Bakım zamanı geldi",
  upcoming: "Bakım yaklaşıyor",
  working: "Çalışıyor",
  shelf: "Rafta",
  retired: "Kullanım dışı",
});
const PLAN_INTERVAL_OPTIONS = options({ day: "Gün", month: "Ay" });

/** A value's word; the value itself when the list has none. */
const labelOf = (list: readonly Option[], value: string): string =>
  list.find((option) => option.value === value)?.label ?? value;

type ProductType = (typeof PRODUCT_TYPE_OPTIONS)[number]["value"];
type WarehouseRole = keyof typeof WAREHOUSE_ROLES;
type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];
type PostingKind = (typeof POSTING_KINDS)[number];
type OperationStatus = (typeof OPERATION_STATUSES)[number];
type OperationEvent = (typeof OPERATION_EVENTS)[number];
type DisposalReason = (typeof DISPOSAL_REASONS)[number];
type ReturnReason = (typeof RETURN_REASONS)[number];
type ControlStage = (typeof CONTROL_STAGES)[number];
type EquipmentState = (typeof EQUIPMENT_STATE_OPTIONS)[number]["value"];
type NonconformityDecision = (typeof NONCONFORMITY_DECISIONS)[number];
type NonconformityOrigin = (typeof NONCONFORMITY_ORIGINS)[number];
type LotState = (typeof LOT_STATES)[number];
type OutsourceStatus = (typeof OUTSOURCE_STATUSES)[number];

export type {
  ControlStage,
  DisposalReason,
  EquipmentState,
  LotState,
  NonconformityDecision,
  NonconformityOrigin,
  OperationEvent,
  OperationStatus,
  Option,
  OutsourceStatus,
  PostingKind,
  ProductType,
  ReturnReason,
  WarehouseRole,
  WorkOrderStatus,
};
export {
  ACTION_STATUS_OPTIONS,
  ACTION_STATUSES,
  CONTROL_KIND_OPTIONS,
  CONTROL_KINDS,
  CONTROL_STAGE_OPTIONS,
  CONTROL_STAGES,
  CUSTOMER_ORDER_STATUS_OPTIONS,
  DISPOSAL_REASON_OPTIONS,
  DISPOSAL_REASONS,
  EQUIPMENT_KIND_OPTIONS,
  EQUIPMENT_KINDS,
  EQUIPMENT_STATE_OPTIONS,
  EVENT_SOURCE_OPTIONS,
  EVENT_SOURCES,
  FIRST_REASONS,
  INSPECTION_RESULT_OPTIONS,
  INSPECTION_RESULTS,
  labelOf,
  LOT_STATE_OPTIONS,
  LOT_STATES,
  MOVEMENT_KIND_OPTIONS,
  NONCONFORMITY_DECISION_OPTIONS,
  NONCONFORMITY_DECISIONS,
  NONCONFORMITY_ORIGIN_OPTIONS,
  NONCONFORMITY_ORIGINS,
  NONCONFORMITY_STATUS_OPTIONS,
  NONCONFORMITY_STATUSES,
  OPERATION_EVENT_OPTIONS,
  OPERATION_EVENTS,
  OPERATION_STATUS_OPTIONS,
  OPERATION_STATUSES,
  OUTSOURCE_STATUS_OPTIONS,
  OUTSOURCE_STATUSES,
  PACKAGE_KIND_OPTIONS,
  PACKAGE_KINDS,
  PACKAGE_STATUS_OPTIONS,
  PACKAGE_STATUSES,
  PLAN_INTERVAL_OPTIONS,
  POSTING_KIND_OPTIONS,
  POSTING_KINDS,
  PRODUCT_TYPE_OPTIONS,
  PURCHASE_ORDER_STATUS_OPTIONS,
  REASON_KIND_OPTIONS,
  REASON_KINDS,
  RECEIPT_STATUS_OPTIONS,
  RETURN_REASON_OPTIONS,
  RETURN_REASONS,
  SHIPMENT_STATUS_OPTIONS,
  WAREHOUSE_ROLES,
  WORK_ORDER_STATUS_OPTIONS,
  WORK_ORDER_STATUSES,
};
