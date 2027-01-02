import {
  defineReport,
  labelSql,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import { WORK_ORDER_STATUS_OPTIONS } from "@handijitcom/engine-manufacturing-and-erp";
import { POSTED } from "../production/orders";
import {
  inKurus,
  PRODUCT_COLUMN,
  PRODUCT_FILTER,
  PRODUCT_SQL,
  quantity,
  TRY,
  UNIT_JOIN,
} from "./parts";
import type { ReportAnswers } from "./parts";

const EVENT_OF = (kinds: string): string =>
  `(SELECT e.kind FROM commercialdocument_event e WHERE e.document_id = d.id AND e.kind IN (${kinds})
    ORDER BY e.created_at DESC, e.id DESC LIMIT 1)`;
/** The parts of a cost, as `CostJson` keeps them. */
const cost = (side: string, part: string): string =>
  `turn * ${inKurus(`json_extract(cost, '$.${side}.${part}')`)}`;

/** A unit's cost to the kuruş from 1 TL up; a cheaper piece keeps what it is told apart by. */
const readable = (price: string): string =>
  `CASE WHEN ABS(${price}) >= 10000 THEN CAST(ROUND(${price} / 100.0) AS INTEGER) * 100 ELSE ${price} END`;

/** Sipariş ve maliyet: how far each order is, what each work order cost (R02, R05, R06). */
const orderReports = ({
  openCosts,
  today,
}: ReportAnswers): readonly ReportDefinition[] => [
  defineReport({
    id: "orders.progress",
    group: "orders",
    title: "Sipariş ilerlemesi ve termin",
    description:
      "Açık siparişlerin her satırı: üretilen, sevk edilen, kalan, bulunduğu operasyon ve gecikme.",
    keywords: "termin gecikme müşteri sevk",
    source: () => ({
      sql: `SELECT *, MAX(0, quantity - shipped) AS open_qty,
          CASE WHEN due_on < ? THEN CAST(julianday(?) - julianday(due_on) AS INTEGER) ELSE 0 END AS late_days
        FROM (SELECT x.id AS id, d.number, c.name AS customer, c.name_sort AS customer_sort, c.search AS account_search,
            ${PRODUCT_SQL}, COALESCE(d.agreed_delivery_date, d.delivery_date) AS due_on, x.quantity,
            IFNULL(g.delivered_quantity, 0) AS shipped,
            (SELECT IFNULL(SUM(m.quantity), 0) FROM mfg_work_order w CROSS JOIN ${POSTED}
              WHERE w.order_line_id = x.id AND w.deleted_at IS NULL
                AND g.work_order_id = w.id AND g.kind = 'output' AND g.reversed_at IS NULL) AS made,
            IFNULL((SELECT o.name FROM mfg_work_order w JOIN mfg_wo_operation o ON o.work_order_id = w.id
              WHERE w.order_line_id = x.id AND w.status IN ('released', 'in_progress') AND w.deleted_at IS NULL
                AND o.deleted_at IS NULL AND o.status <> 'done' ORDER BY w.code, o.seq LIMIT 1), '') AS operation
          FROM commercialdocument_document d JOIN commercialdocument_line x ON x.document_id = d.id AND x.deleted_at IS NULL
          LEFT JOIN commercialdocument_line_progress g ON g.line_id = x.id
          JOIN party_account a ON a.id = d.account_id JOIN party_contact c ON c.id = a.contact_id
          JOIN product_variant v ON v.id = x.item_id JOIN product_product p ON p.id = v.product_id ${UNIT_JOIN}
          WHERE d.type = 'sales_order' AND d.status = 'final' AND d.deleted_at IS NULL
            AND ${EVENT_OF("'cancelled'")} IS NULL
            AND IFNULL(${EVENT_OF("'closed', 'reopened'")}, '') <> 'closed')
        WHERE quantity > shipped`,
      params: [today(), today()],
    }),
    rowKey: "id",
    columns: [
      reportColumn.code("number", "Sipariş"),
      reportColumn.text("customer", "Müşteri", {
        sort: "customer_sort",
        width: 28,
      }),
      PRODUCT_COLUMN,
      quantity("quantity", "Sipariş edilen"),
      quantity("made", "Üretilen"),
      quantity("shipped", "Sevk edilen"),
      quantity("open_qty", "Kalan"),
      reportColumn.text("operation", "Bulunduğu operasyon", { width: 18 }),
      reportColumn.day("due_on", "Termin"),
      reportColumn.integer("late_days", "Gecikme (gün)", "max"),
    ],
    filters: [reportFilter.account(), PRODUCT_FILTER],
    groupings: [
      { key: "customer", label: "Müşteriye göre", columns: ["customer"] },
      { key: "product", label: "Ürüne göre", columns: ["product"] },
    ],
    sort: { key: "due_on", direction: "asc" },
  }),
  defineReport({
    id: "costing.orders",
    group: "costing",
    title: "Üretim emri maliyeti",
    description:
      "Her emrin gerçekleşen malzeme, dönüşüm ve genel gideri, standarttan farkı. Açık emirde bugüne kadarki. Sonraki bir gün yeniden açılan, o gün düşülür.",
    keywords: "gerçekleşen standart fark birim",
    source: () => ({
      // Read out of the list once: its text would be gone through again for every order and amount.
      sql: `WITH open_cost AS MATERIALIZED (SELECT key, value FROM json_each(?))
      SELECT id, code, status, status_name, report_day(at) AS day, product_code, product, product_sort, product_search, unit,
        turn * json_extract(cost, '$.good') AS good, ${cost("actual", "material")} AS material,
        ${cost("actual", "conversion")} AS conversion, ${cost("actual", "overhead")} AS overhead,
        ${cost("actual", "total")} AS total, ${cost("standard", "total")} AS standard,
        ${cost("difference", "total")} AS difference, CASE turn WHEN 1 THEN ${readable("json_extract(cost, '$.unit')")} END AS unit_cost
      FROM (SELECT 1 AS turn, t.id, t.code, t.status, ${labelSql("t.status", WORK_ORDER_STATUS_OPTIONS)} AS status_name,
          t.closed_at AS at, ${PRODUCT_SQL},
          CASE t.status WHEN 'closed' THEN t.cost_json ELSE n.value END AS cost
        FROM mfg_work_order t JOIN product_product p ON p.id = t.product_id ${UNIT_JOIN}
        LEFT JOIN open_cost n ON n.key = t.id
        WHERE t.deleted_at IS NULL AND t.status IN ('in_progress', 'completed', 'closed')
        -- A closing taken back on a later day: whole on its own day, off on the day of the reopening.
        UNION ALL SELECT w.turn, r.id || w.turn, t.code, 'closed', w.status_name,
          CASE w.turn WHEN 1 THEN r.closed_at ELSE r.reopened_at END, ${PRODUCT_SQL}, r.cost_json
        FROM mfg_reopening r
        JOIN (SELECT 1 AS turn, ${labelSql("'closed'", WORK_ORDER_STATUS_OPTIONS)} AS status_name
          UNION ALL SELECT -1, 'Yeniden açıldı') w
        JOIN mfg_work_order t ON t.id = r.work_order_id AND t.deleted_at IS NULL
        JOIN product_product p ON p.id = t.product_id ${UNIT_JOIN})`,
      params: [JSON.stringify(openCosts())],
    }),
    rowKey: "id",
    columns: [
      reportColumn.code("code", "Üretim emri"),
      PRODUCT_COLUMN,
      reportColumn.text("status_name", "Durum"),
      reportColumn.day("day", "Kapanış"),
      quantity("good", "Sağlam"),
      reportColumn.money("material", "Malzeme", TRY),
      reportColumn.money("conversion", "Dönüşüm", TRY),
      reportColumn.money("overhead", "Genel gider", TRY),
      reportColumn.money("total", "Gerçekleşen", TRY),
      reportColumn.money("standard", "Standart", TRY),
      // Above zero it cost more: a minus is the good news here.
      reportColumn.money("difference", "Fark", { ...TRY, neutral: true }),
      {
        key: "unit_cost",
        label: "Birim maliyet",
        kind: "price",
        ...TRY,
      },
    ],
    filters: [
      reportFilter.period("day", { label: "Kapanış" }),
      reportFilter.choice("status", "Durum", {
        column: "status",
        options: WORK_ORDER_STATUS_OPTIONS.filter(({ value }) =>
          ["in_progress", "completed", "closed"].includes(value)
        ),
      }),
      PRODUCT_FILTER,
    ],
    groupings: [{ key: "product", label: "Ürüne göre", columns: ["product"] }],
    sort: { key: "code", direction: "desc" },
  }),
  defineReport({
    id: "costing.standard",
    group: "costing",
    title: "Ürün standart maliyeti",
    description:
      "Reçete ve istasyon saat ücretinden hesaplanan birim maliyet, parçalarıyla.",
    keywords: "reçete malzeme dönüşüm genel gider",
    source: `SELECT p.id AS id, ${PRODUCT_SQL}, s.material, s.conversion, s.overhead, s.total,
        r.revision, report_day(s.computed_at) AS day
      FROM mfg_standard_cost s JOIN product_product p ON p.id = s.product_id AND p.deleted_at IS NULL ${UNIT_JOIN}
      JOIN manufacturing_recipe r ON r.id = s.bom_revision_id`,
    rowKey: "id",
    columns: [
      reportColumn.code("product_code", "Kod"),
      PRODUCT_COLUMN,
      reportColumn.text("unit", "Birim", { width: 8 }),
      {
        key: "material",
        label: "Malzeme",
        kind: "price",
        decimals: 4,
        ...TRY,
        sort: true,
      },
      {
        key: "conversion",
        label: "Dönüşüm",
        kind: "price",
        decimals: 4,
        ...TRY,
      },
      {
        key: "overhead",
        label: "Genel gider",
        kind: "price",
        decimals: 4,
        ...TRY,
      },
      {
        key: "total",
        label: "Birim maliyet",
        kind: "price",
        decimals: 4,
        ...TRY,
        sort: true,
      },
      { key: "revision", label: "Reçete sürümü", kind: "integer" },
      reportColumn.day("day", "Hesaplandı"),
    ],
    filters: [PRODUCT_FILTER],
    sort: { key: "product", direction: "asc" },
  }),
];

export { orderReports };
