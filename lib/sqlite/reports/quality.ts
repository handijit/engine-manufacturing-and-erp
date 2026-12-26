import {
  defineReport,
  labelSql,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import {
  ACTION_STATUS_OPTIONS,
  CONTROL_STAGE_OPTIONS,
  INSPECTION_RESULT_OPTIONS,
  NONCONFORMITY_DECISION_OPTIONS,
  NONCONFORMITY_ORIGIN_OPTIONS,
  NONCONFORMITY_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import {
  PRODUCT_COLUMN,
  PRODUCT_FILTER,
  PRODUCT_SQL,
  quantity,
  staffName,
  UNIT_JOIN,
} from "./parts";
import type { ReportAnswers } from "./parts";
import { minutesSql } from "./taken-back";

const EQUIPMENT_COLUMN = reportColumn.text("equipment", "Makine ya da kalıp", {
  sort: "equipment",
  width: 26,
});
const STATION = reportColumn.text("station", "İstasyon");
/** The day a service was written, or the later one it was written for. */
const writtenOn = (row: string): string =>
  `MAX(${row}.done_on, report_day(${row}.created_at))`;
const BY_EQUIPMENT = {
  key: "equipment",
  label: "Makineye göre",
  columns: ["equipment"],
} as const;

/** Kalite ve bakım: what was controlled, what was wrong, what is served and broke (R12-R15). */
const qualityReports = ({
  servicePlans,
  today,
}: ReportAnswers): readonly ReportDefinition[] => [
  defineReport({
    id: "quality.controls",
    group: "quality",
    title: "Kontrol sonuçları",
    description:
      "Tamamlanan kontroller; ürün, tedarikçi ve aşama bazında geçen ve kalan.",
    keywords: "giriş son ölçüm geçti kaldı",
    source: `SELECT i.id AS id, i.code, report_day(i.completed_at) AS day, ${PRODUCT_SQL}, IFNULL(l.lot_no, '') AS lot,
        k.stage, ${labelSql("k.stage", CONTROL_STAGE_OPTIONS)} AS stage_name, i.result,
        ${labelSql("i.result", INSPECTION_RESULT_OPTIONS)} AS result_name, ${staffName("i.inspector_id")} AS inspector,
        IFNULL((SELECT c.name FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
          JOIN party_contact c ON c.id = a.contact_id WHERE d.type = 'purchase_dispatch' AND (d.id = i.source_id
            OR d.id = (SELECT m.source_id FROM stock_movement m WHERE m.lot_id = i.lot_id AND m.kind = 'receipt' LIMIT 1))
          LIMIT 1), '') AS supplier, 1 AS count, i.result = 'passed' AS passed, i.result = 'failed' AS failed
      FROM mfg_inspection i JOIN mfg_control_plan k ON k.id = i.plan_id JOIN product_product p ON p.id = k.product_id
      ${UNIT_JOIN} LEFT JOIN stock_lot l ON l.id = i.lot_id WHERE i.deleted_at IS NULL AND i.result <> 'pending'`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      reportColumn.code("code", "Kontrol"),
      PRODUCT_COLUMN,
      reportColumn.code("lot", "Lot"),
      reportColumn.text("supplier", "Tedarikçi", { width: 24 }),
      reportColumn.text("stage_name", "Aşama"),
      reportColumn.text("inspector", "Kontrol eden"),
      reportColumn.text("result_name", "Sonuç"),
      reportColumn.integer("passed", "Geçen", "sum"),
      reportColumn.integer("failed", "Kalan", "sum"),
    ],
    filters: [
      reportFilter.period("day", { default: "month" }),
      reportFilter.choice("stage", "Aşama", {
        column: "stage",
        options: CONTROL_STAGE_OPTIONS,
      }),
      PRODUCT_FILTER,
    ],
    groupings: [
      { key: "product", label: "Ürüne göre", columns: ["product"] },
      { key: "supplier", label: "Tedarikçiye göre", columns: ["supplier"] },
      { key: "stage", label: "Aşamaya göre", columns: ["stage_name"] },
    ],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "quality.nonconformities",
    group: "quality",
    title: "Uygunsuzluklar",
    description:
      "Nereden çıktığı, miktarı, kararı ve düzeltici faaliyetleriyle uygunsuzluklar.",
    keywords: "hurda iade karar düzeltici",
    source: `SELECT n.id AS id, n.code, report_day(n.opened_at) AS day, n.origin, n.status,
        ${labelSql("n.origin", NONCONFORMITY_ORIGIN_OPTIONS)} AS origin_name, ${PRODUCT_SQL}, IFNULL(l.lot_no, '') AS lot,
        n.qty AS quantity, IFNULL(${labelSql("n.decision", NONCONFORMITY_DECISION_OPTIONS)}, 'Karar bekliyor') AS decision_name,
        ${labelSql("n.status", NONCONFORMITY_STATUS_OPTIONS)} AS status_name, n.description, 1 AS count,
        (SELECT COUNT(*) FROM mfg_corrective_action f WHERE f.nonconformity_id = n.id AND f.deleted_at IS NULL) AS actions
      FROM mfg_nonconformity n JOIN product_product p ON p.id = n.product_id ${UNIT_JOIN}
      LEFT JOIN stock_lot l ON l.id = n.lot_id WHERE n.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      reportColumn.code("code", "No"),
      reportColumn.text("origin_name", "Nereden çıktı"),
      PRODUCT_COLUMN,
      reportColumn.code("lot", "Lot"),
      quantity("quantity", "Miktar"),
      reportColumn.text("description", "Açıklama", { width: 34 }),
      reportColumn.text("decision_name", "Karar"),
      reportColumn.text("status_name", "Durum"),
      reportColumn.integer("actions", "Düzeltici faaliyet", "sum"),
    ],
    filters: [
      reportFilter.period("day"),
      reportFilter.choice("origin", "Nereden çıktı", {
        column: "origin",
        options: NONCONFORMITY_ORIGIN_OPTIONS,
      }),
      reportFilter.choice("status", "Durum", {
        column: "status",
        options: NONCONFORMITY_STATUS_OPTIONS,
      }),
      PRODUCT_FILTER,
    ],
    groupings: [
      { key: "origin", label: "Çıktığı yere göre", columns: ["origin_name"] },
      { key: "decision", label: "Karara göre", columns: ["decision_name"] },
      { key: "product", label: "Ürüne göre", columns: ["product"] },
    ],
    sort: { key: "code", direction: "desc" },
  }),
  defineReport({
    id: "quality.actions",
    group: "quality",
    title: "Düzeltici faaliyetler",
    description: "Sorumlusu, son günü, etkinlik kontrolü ve gecikmesiyle.",
    keywords: "döf sorumlu etkinlik geciken",
    source: () => ({
      sql: `SELECT f.id AS id, f.code, f.subject, IFNULL(n.code, '') AS nonconformity, ${staffName("f.owner_id")} AS owner,
          f.due_on, f.done_on, f.checked_on, f.status, ${labelSql("f.status", ACTION_STATUS_OPTIONS)} AS status_name,
          CASE WHEN f.status = 'open' AND f.due_on < ? THEN CAST(julianday(?) - julianday(f.due_on) AS INTEGER) ELSE 0 END
            AS late_days
        FROM mfg_corrective_action f LEFT JOIN mfg_nonconformity n ON n.id = f.nonconformity_id
        WHERE f.deleted_at IS NULL`,
      params: [today(), today()],
    }),
    rowKey: "id",
    columns: [
      reportColumn.code("code", "No"),
      reportColumn.text("subject", "Konu", { width: 34 }),
      reportColumn.code("nonconformity", "Uygunsuzluk"),
      reportColumn.text("owner", "Sorumlu", { sort: "owner", width: 24 }),
      reportColumn.day("due_on", "Son gün"),
      reportColumn.day("done_on", "Tamamlandı"),
      reportColumn.day("checked_on", "Etkinlik kontrolü"),
      reportColumn.text("status_name", "Durum"),
      reportColumn.integer("late_days", "Gecikme (gün)", "max"),
    ],
    filters: [
      reportFilter.choice("status", "Durum", {
        column: "status",
        options: ACTION_STATUS_OPTIONS,
      }),
    ],
    sort: { key: "code", direction: "desc" },
  }),
  defineReport({
    id: "equipment.plans",
    group: "equipment",
    title: "Bakım takvimi",
    description:
      "Her makine ve kalıbın bakımları: son yapılan, sıradaki gün ve sayaç, durumu.",
    keywords: "geciken yaklaşan bakım sayaç",
    // The plans as Bakım shows them.
    source: () => ({
      sql: `SELECT n.value ->> 'plan' AS id, n.value ->> 'equipmentName' AS equipment, IFNULL(n.value ->> 'workcenterName', '') AS station,
        n.value ->> 'name' AS plan, n.value ->> 'lastOn' AS last_on, n.value ->> 'nextOn' AS next_on,
        n.value ->> 'meter' AS meter, n.value ->> 'nextMeter' AS next_meter, n.value ->> 'statusName' AS status_name
      FROM json_each(?) n`,
      params: [JSON.stringify(servicePlans())],
    }),
    rowKey: "id",
    columns: [
      EQUIPMENT_COLUMN,
      STATION,
      reportColumn.text("plan", "Bakım", { width: 22 }),
      reportColumn.day("last_on", "Son yapılan"),
      reportColumn.day("next_on", "Sıradaki gün"),
      { key: "meter", label: "Sayaç", kind: "integer" },
      { key: "next_meter", label: "Sıradaki sayaç", kind: "integer" },
      reportColumn.text("status_name", "Durum"),
    ],
    sort: { key: "next_on", direction: "asc" },
  }),
  defineReport({
    id: "equipment.services",
    group: "equipment",
    title: "Yapılan bakımlar",
    description:
      "Hangi makineye ne zaman, hangi sayaçta ne yapıldı. Sonraki bir gün geri alınan, o gün de yazılır.",
    keywords: "bakım geçmişi",
    source: `SELECT x.id AS id, CASE x.kind WHEN 'done' THEN x.done_on ELSE report_day(x.created_at) END AS day, o.name AS equipment, IFNULL(w.name, '') AS station, r.name AS plan,
        x.meter, CASE x.kind WHEN 'done' THEN x.note ELSE 'Geri alındı: ' || x.note END AS work
      FROM asset_plan_completion x JOIN asset_plan_rule r ON r.id = x.rule_id JOIN asset_object o ON o.id = x.object_id
      JOIN mfg_equipment e ON e.object_id = o.id LEFT JOIN mfg_workcenter w ON w.id = e.workcenter_id
      LEFT JOIN asset_plan_completion y ON y.id = CASE x.kind WHEN 'done' THEN x.voided_by ELSE x.target_id END
      WHERE y.id IS NULL OR CASE x.kind WHEN 'done' THEN report_day(y.created_at) > ${writtenOn("x")}
        ELSE report_day(x.created_at) > ${writtenOn("y")} END`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      EQUIPMENT_COLUMN,
      STATION,
      reportColumn.text("plan", "Bakım", { width: 22 }),
      { key: "meter", label: "Sayaç", kind: "integer" },
      reportColumn.text("work", "Yapılan iş", { width: 36 }),
    ],
    filters: [reportFilter.period("day")],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "equipment.breakdowns",
    group: "equipment",
    title: "Arızalar",
    description: "Makine başına arıza sayısı ve giderme süresi.",
    keywords: "arıza süre tamir",
    source: `SELECT b.id AS id, b.code, report_day(b.reported_at) AS day, o.name AS equipment, IFNULL(w.name, '') AS station,
        b.description, b.work_done AS work, b.fixed_by AS fixed_by, 1 AS count,
        ${minutesSql("b.reported_at", "b.fixed_at")} AS minutes
      FROM mfg_breakdown b JOIN mfg_equipment e ON e.id = b.equipment_id JOIN asset_object o ON o.id = e.object_id
      LEFT JOIN mfg_workcenter w ON w.id = e.workcenter_id WHERE b.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      reportColumn.code("code", "No"),
      EQUIPMENT_COLUMN,
      STATION,
      reportColumn.text("description", "Ne oldu", { width: 32 }),
      reportColumn.text("work", "Yapılan iş", { width: 28 }),
      reportColumn.text("fixed_by", "Yapan"),
      reportColumn.count("Arıza"),
      reportColumn.integer("minutes", "Giderme (dakika)", "sum"),
    ],
    filters: [reportFilter.period("day")],
    groupings: [BY_EQUIPMENT],
    sort: { key: "day", direction: "desc" },
  }),
];

export { qualityReports };
