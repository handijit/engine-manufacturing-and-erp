import { zonedTimeToInstant } from "@handijitcom/date";
import {
  defineReport,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { FilterValues, ReportDefinition } from "@handijitcom/report";

import {
  EVENT_JOIN,
  PRODUCT_COLUMN,
  PRODUCT_FILTER,
  PRODUCT_SQL,
  quantity,
  staffName,
} from "./parts";
import { countedEvent, EVENT_TURN, spansOf } from "./taken-back";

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

/**
 * The lines of the ledger in the report's period, by the instants it begins and ends at: the day
 * of every line would take longer to read than the report.
 */
const inPeriod = (at: string): string => `${at} >= ? AND ${at} < ?`;
const IN_PERIOD = inPeriod("g.at");
const periodParams = (values: FilterValues): string[] => {
  const [from, to] = periodDays(values);
  return [
    new Date(zonedTimeToInstant(from, "00:00")).toISOString(),
    new Date(zonedTimeToInstant(to, "23:59:59") + 1_000).toISOString(),
  ];
};
/** Of the goods made or spoilt (`g`): a quantity, or what a later day took off. */
const COUNTED = `g.event IN ('good', 'scrap') AND ${countedEvent("g")}`;
const quantityOf = (event: "good" | "scrap"): string =>
  `CASE g.event WHEN '${event}' THEN ${EVENT_TURN} * g.qty ELSE 0 END`;
/**
 * What came in and what was spoilt by the entries of goods of the orders without operations, as
 * lines of the ledger: on the day of the entry and, taken back on a later day, off on that one.
 * CROSS JOIN keeps the order they are read in: from the period's entries to their movements. Left
 * to itself SQLite reads the movements of every entry there ever was, whatever the period.
 */
const ENTRIES = (["at", "reversed_at"] as const).flatMap((at) => {
  const turn = at === "at" ? 1 : -1;
  const counts = `(g.reversed_at IS NULL OR report_day(g.reversed_at) > report_day(g.at))
    AND ${inPeriod(`g.${at}`)}`;
  return [
    `SELECT t.product_id, 'Mamul girişi', 'scrap', g.scrap_reason_id, ${String(turn)} * g.scrap_qty
      FROM mfg_posting g JOIN mfg_work_order t ON t.id = g.work_order_id
      WHERE g.scrap_qty > 0 AND ${counts}`,
    `SELECT t.product_id, 'Mamul girişi', 'good', NULL, ${String(turn)} * m.quantity
      FROM mfg_posting g CROSS JOIN mfg_work_order t ON t.id = g.work_order_id
      CROSS JOIN stock_movement m ON m.source_type = 'mfg.posting' AND m.source_id = g.id AND m.reverses_id IS NULL
      WHERE g.kind = 'output' AND ${counts} AND NOT EXISTS (SELECT 1 FROM mfg_wo_operation o
        WHERE o.work_order_id = t.id AND o.deleted_at IS NULL)`,
  ];
});
/** Said by every report that takes off on a later day. */
const LATER = "Sonraki bir gün geri alınan, geri alındığı günden düşülür.";

/** Üretim: what the stations made, lost and waited for (R01, R03, R04, R11). */
const PRODUCTION_REPORTS: readonly ReportDefinition[] = [
  defineReport({
    id: "shopfloor.daily",
    group: "shopfloor",
    title: "Günlük üretim",
    description: `Her gün, emir ve istasyon için sağlam ve fire adedi. ${LATER}`,
    keywords: "adet sağlam fire atölye",
    source: (values) => ({
      // Added up first, so that the order and the product are looked up once a line of the report.
      sql: `SELECT g.day || o.id AS id, g.day AS day, t.code AS order_code, ${PRODUCT_SQL},
        o.name AS operation, w.name AS station, g.good AS good, g.scrap AS scrap
      FROM (SELECT report_day(g.at) AS day, g.operation_id, SUM(${quantityOf("good")}) AS good,
          SUM(${quantityOf("scrap")}) AS scrap
        FROM mfg_operation_log g WHERE ${COUNTED} AND ${IN_PERIOD} GROUP BY 1, 2) g ${EVENT_JOIN}`,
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
    description: `Hangi istasyon, ne zaman, neden ve kaç dakika durdu. ${LATER}`,
    keywords: "duruş neden süre bekleme",
    source: `SELECT g.id AS id, report_day(g.at) AS day, w.name AS station, o.name AS operation, t.code AS order_code,
        n.name AS reason, n.planned AS planned, ${staffName("g.employee_id")} AS person, g.turn AS count,
        g.minutes
      FROM ${spansOf("'down_start'")} g ${EVENT_JOIN} JOIN mfg_reason n ON n.id = g.reason_id`,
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
    description: `Ürün ve operasyon başına fire, nedeni ve üretilene oranı. ${LATER}`,
    keywords: "fire hurda neden oran",
    source: (values) => ({
      sql: `WITH made AS (SELECT t.product_id, o.name AS operation, g.event, g.reason_id, ${EVENT_TURN} * g.qty AS qty
            FROM mfg_operation_log g JOIN mfg_wo_operation o ON o.id = g.operation_id
            JOIN mfg_work_order t ON t.id = o.work_order_id
            WHERE ${COUNTED} AND ${IN_PERIOD}
            UNION ALL ${ENTRIES.join(" UNION ALL ")})
          SELECT m.product_id || m.operation || IFNULL(m.reason_id, '') AS id, ${PRODUCT_SQL}, m.operation,
            IFNULL(n.name, 'Nedeni yazılmadı') AS reason,
            SUM(m.qty) AS scrap,
            -- Of a period that only takes off there is no rate.
            CASE WHEN SUM(m.qty) > 0 THEN (SELECT CASE WHEN SUM(a.qty) > 0
              THEN CAST(ROUND(10000.0 * SUM(m.qty) / SUM(a.qty)) AS INTEGER) END FROM made a
              WHERE a.product_id = m.product_id AND a.operation = m.operation) END AS rate
          FROM made m LEFT JOIN mfg_reason n ON n.id = m.reason_id JOIN product_product p ON p.id = m.product_id
          JOIN product_unit u ON u.id = p.base_unit_id
          WHERE m.event = 'scrap' GROUP BY m.product_id, m.operation, m.reason_id HAVING SUM(m.qty) <> 0`,
      params: Array.from({ length: 1 + ENTRIES.length }, () =>
        periodParams(values)
      ).flat(),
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
    description: `Kim, hangi gün, kaç sağlam ve fire yazdı, kaç dakika çalıştı. ${LATER}`,
    keywords: "çalışan işçi adet süre",
    source: (values) => ({
      sql: `SELECT day || person || unit AS id, day, person, unit, SUM(good) AS good, SUM(scrap) AS scrap,
        SUM(minutes) AS minutes
      FROM (SELECT g.day, ${staffName("g.employee_id")} AS person, u.symbol AS unit, g.good, g.scrap, g.minutes
        FROM (SELECT day, employee_id, operation_id, SUM(good) AS good, SUM(scrap) AS scrap,
            SUM(minutes) AS minutes
          FROM (SELECT report_day(g.at) AS day, g.employee_id, g.operation_id, ${quantityOf("good")} AS good,
              ${quantityOf("scrap")} AS scrap, 0 AS minutes
            FROM mfg_operation_log g
            WHERE ${COUNTED} AND g.employee_id IS NOT NULL AND ${IN_PERIOD}
            UNION ALL SELECT report_day(g.at), g.employee_id, g.operation_id, 0, 0, IFNULL(g.minutes, 0)
            FROM ${spansOf("'start', 'resume', 'down_end'", inPeriod)} g
            WHERE g.employee_id IS NOT NULL)
          GROUP BY day, employee_id, operation_id) g ${EVENT_JOIN})
      GROUP BY day, person, unit`,
      // The goods' once, the minutes' three times.
      params: Array.from({ length: 4 }, () => periodParams(values)).flat(),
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
