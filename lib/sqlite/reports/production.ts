import {
  defineReport,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { FilterValues, ReportDefinition } from "@handijitcom/report";

import {
  EVENT_JOIN,
  minutesSql,
  PRODUCT_COLUMN,
  PRODUCT_FILTER,
  PRODUCT_SQL,
  quantity,
  staffName,
  STANDS_SQL,
} from "./parts";

const DAY = reportColumn.day("day", "Tarih");
const ORDER = reportColumn.code("order_code", "Üretim emri");
const STATION = reportColumn.text("station", "İstasyon", {
  sort: "station",
  width: 18,
});
const OPERATION = reportColumn.text("operation", "Operasyon", { width: 18 });
const PERIOD = reportFilter.period("day", { default: "month" });
const BY_STATION = {
  key: "station",
  label: "İstasyona göre",
  columns: ["station"],
} as const;

/** The lines of the ledger in the report's period; their instants are indexed, their days not. */
const IN_PERIOD = `report_day(g.at) BETWEEN ? AND ?
  AND g.at >= date(?, '-1 day') AND g.at < date(?, '+2 days')`;
const periodParams = (values: FilterValues): string[] => {
  const days = periodDays(values);
  return [...days, ...days];
};

/** From each line that sets a station to work (or stops it) to the next that changes it. */
const spans = (events: string, where = "1"): string =>
  `(SELECT g.*, (SELECT MIN(n.at) FROM mfg_operation_log n WHERE n.operation_id = g.operation_id
      AND n.event NOT IN ('good', 'scrap') AND (n.at, n.id) > (g.at, g.id) AND n.reverses_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM mfg_operation_log r WHERE r.reverses_id = n.id)) AS until
    FROM mfg_operation_log g WHERE g.event IN (${events}) AND ${STANDS_SQL} AND ${where})`;

/** Üretim: what the stations made, lost and waited for (R01, R03, R04, R11). */
const PRODUCTION_REPORTS: readonly ReportDefinition[] = [
  defineReport({
    id: "shopfloor.daily",
    group: "shopfloor",
    title: "Günlük üretim",
    description: "Her gün, emir ve istasyon için sağlam ve fire adedi.",
    keywords: "adet sağlam fire atölye",
    source: (values) => ({
      sql: `SELECT report_day(g.at) || o.id AS id, report_day(g.at) AS day, t.code AS order_code, ${PRODUCT_SQL},
        o.name AS operation, w.name AS station, SUM(CASE g.event WHEN 'good' THEN g.qty ELSE 0 END) AS good,
        SUM(CASE g.event WHEN 'scrap' THEN g.qty ELSE 0 END) AS scrap
      FROM mfg_operation_log g ${EVENT_JOIN}
      WHERE g.event IN ('good', 'scrap') AND ${STANDS_SQL} AND ${IN_PERIOD} GROUP BY 1`,
      params: periodParams(values),
    }),
    rowKey: "id",
    columns: [
      DAY,
      ORDER,
      PRODUCT_COLUMN,
      OPERATION,
      STATION,
      quantity("good", "Sağlam"),
      quantity("scrap", "Fire"),
    ],
    filters: [reportFilter.sourcePeriod(), PRODUCT_FILTER],
    groupings: [
      { key: "day", label: "Güne göre", columns: ["day"] },
      BY_STATION,
    ],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "shopfloor.downtime",
    group: "shopfloor",
    title: "Duruşlar",
    description: "Hangi istasyon, ne zaman, neden ve kaç dakika durdu.",
    keywords: "duruş neden süre bekleme",
    source: `SELECT g.id AS id, report_day(g.at) AS day, w.name AS station, o.name AS operation, t.code AS order_code,
        n.name AS reason, n.planned AS planned, ${staffName("g.employee_id")} AS person, 1 AS count,
        ${minutesSql("g.at", "g.until")} AS minutes
      FROM ${spans("'down_start'")} g ${EVENT_JOIN} JOIN mfg_reason n ON n.id = g.reason_id`,
    rowKey: "id",
    columns: [
      DAY,
      STATION,
      OPERATION,
      ORDER,
      reportColumn.text("reason", "Neden", { width: 22 }),
      { key: "planned", label: "Planlı", kind: "boolean" },
      reportColumn.text("person", "Personel"),
      { ...reportColumn.count("Duruş"), only: "file" },
      reportColumn.integer("minutes", "Süre (dakika)", "sum"),
    ],
    filters: [PERIOD],
    groupings: [
      { key: "reason", label: "Nedene göre", columns: ["reason"] },
      BY_STATION,
    ],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "shopfloor.scrap",
    group: "shopfloor",
    title: "Fire nedenleri ve oranı",
    description: "Ürün ve operasyon başına fire, nedeni ve üretilene oranı.",
    keywords: "fire hurda neden oran",
    source: (values) => ({
      sql: `WITH made AS (SELECT t.product_id, o.name AS operation, g.event, g.reason_id, g.qty
            FROM mfg_operation_log g JOIN mfg_wo_operation o ON o.id = g.operation_id
            JOIN mfg_work_order t ON t.id = o.work_order_id
            WHERE g.event IN ('good', 'scrap') AND ${STANDS_SQL} AND ${IN_PERIOD})
          SELECT m.product_id || m.operation || m.reason_id AS id, ${PRODUCT_SQL}, m.operation, n.name AS reason,
            SUM(m.qty) AS scrap, CAST(ROUND(10000.0 * SUM(m.qty) / (SELECT SUM(a.qty) FROM made a
              WHERE a.product_id = m.product_id AND a.operation = m.operation)) AS INTEGER) AS rate
          FROM made m JOIN mfg_reason n ON n.id = m.reason_id JOIN product_product p ON p.id = m.product_id
          JOIN product_unit u ON u.id = p.base_unit_id
          WHERE m.event = 'scrap' GROUP BY m.product_id, m.operation, m.reason_id`,
      params: periodParams(values),
    }),
    rowKey: "id",
    columns: [
      PRODUCT_COLUMN,
      OPERATION,
      reportColumn.text("reason", "Neden", { width: 22 }),
      quantity("scrap", "Fire"),
      { key: "rate", label: "Üretilene oranı", kind: "pct", sort: true },
    ],
    filters: [reportFilter.sourcePeriod(), PRODUCT_FILTER],
    groupings: [
      { key: "reason", label: "Nedene göre", columns: ["reason"] },
      { key: "product", label: "Ürüne göre", columns: ["product"] },
    ],
    sort: { key: "rate", direction: "desc" },
  }),
  defineReport({
    id: "shopfloor.staff",
    group: "shopfloor",
    title: "Personel üretimi",
    description:
      "Kim, hangi gün, kaç sağlam ve fire yazdı, kaç dakika çalıştı.",
    keywords: "çalışan işçi adet süre",
    source: (values) => ({
      sql: `SELECT day || person || unit AS id, day, person, unit, SUM(good) AS good, SUM(scrap) AS scrap,
        SUM(minutes) AS minutes
      FROM (SELECT report_day(g.at) AS day, ${staffName("g.employee_id")} AS person, u.symbol AS unit,
          CASE g.event WHEN 'good' THEN g.qty ELSE 0 END AS good,
          CASE g.event WHEN 'scrap' THEN g.qty ELSE 0 END AS scrap, 0 AS minutes
        FROM mfg_operation_log g ${EVENT_JOIN}
        WHERE g.event IN ('good', 'scrap') AND g.employee_id IS NOT NULL AND ${STANDS_SQL} AND ${IN_PERIOD}
        UNION ALL SELECT report_day(g.at), ${staffName("g.employee_id")}, u.symbol, 0, 0,
          IFNULL(${minutesSql("g.at", "g.until")}, 0)
        FROM ${spans("'start', 'resume', 'down_end'", IN_PERIOD)} g ${EVENT_JOIN} WHERE g.employee_id IS NOT NULL)
      GROUP BY day, person, unit`,
      params: [...periodParams(values), ...periodParams(values)],
    }),
    rowKey: "id",
    columns: [
      DAY,
      reportColumn.text("person", "Personel", { sort: "person", width: 26 }),
      quantity("good", "Sağlam"),
      quantity("scrap", "Fire"),
      reportColumn.integer("minutes", "Çalışma (dakika)", "sum"),
    ],
    filters: [reportFilter.sourcePeriod()],
    groupings: [
      { key: "person", label: "Personele göre", columns: ["person"] },
    ],
    sort: { key: "day", direction: "desc" },
  }),
];

export { PRODUCTION_REPORTS };
