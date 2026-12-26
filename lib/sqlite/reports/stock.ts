import {
  defineReport,
  labelSql,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import {
  LOT_STATE_OPTIONS,
  OUTSOURCE_STATUS_OPTIONS,
  PRODUCT_TYPE_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { heldOf } from "../lots";
import { POSTED } from "../production/orders";
import {
  PRODUCT_COLUMN,
  PRODUCT_FILTER,
  PRODUCT_SQL,
  quantity,
  STANDS_SQL,
  TRY,
  UNIT_JOIN,
} from "./parts";
import type { ReportAnswers } from "./parts";
import { COUNTED_MOVEMENT } from "./taken-back";

const LEVELS = Object.freeze([
  { value: "negative", label: "Eksi stok" },
  { value: "critical", label: "Kritik altında" },
  { value: "enough", label: "Yeterli" },
] as const);
/** What a count found and what was thrown away. */
const DIFFERENCES = Object.freeze([
  { value: "count_shortage", label: "Sayım eksiği" },
  { value: "count_surplus", label: "Sayım fazlası" },
  { value: "scrap", label: "İmha ve hurda" },
] as const);
const LOT_HELD = heldOf("l.id");

/** Stok ve lot: what there is, what is short, where a lot went, what firms hold (R07-R10). */
const stockReports = ({
  needs,
  today,
}: ReportAnswers): readonly ReportDefinition[] => [
  defineReport({
    id: "stock.state",
    group: "stock",
    title: "Stok durumu",
    description:
      "Her ürünün eldeki, karantinadaki ve blokedeki miktarı, kritik seviyesi ve değeri.",
    keywords: "envanter kritik eksi değer",
    source: `SELECT *, CASE WHEN quantity < 0 THEN 'negative' WHEN quantity < critical THEN 'critical'
          ELSE 'enough' END AS level,
        ${labelSql("CASE WHEN quantity < 0 THEN 'negative' WHEN quantity < critical THEN 'critical' ELSE 'enough' END", LEVELS)} AS level_name
      FROM (SELECT v.id AS id, ${PRODUCT_SQL}, ${labelSql("k.code", PRODUCT_TYPE_OPTIONS)} AS type_name,
          IFNULL(t.quantity, 0) AS quantity, IFNULL(t.value, 0) AS value,
          (SELECT IFNULL(SUM(b.quantity), 0) FROM stock_balance b JOIN stock_lot l ON l.id = b.lot_key
            JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual'
            WHERE b.variant_id = v.id AND l.status IN ('quarantine', 'blocked')) AS held,
          IFNULL((SELECT SUM(s.min_qty) FROM stock_item_policy s WHERE s.variant_id = v.id AND s.deleted_at IS NULL), 0)
            AS critical
        FROM product_variant v JOIN product_product p ON p.id = v.product_id AND p.deleted_at IS NULL ${UNIT_JOIN}
        LEFT JOIN product_group k ON k.id = p.group_id
        LEFT JOIN stock_item_total t ON t.variant_id = v.id WHERE v.deleted_at IS NULL)
      WHERE quantity <> 0 OR critical > 0`,
    rowKey: "id",
    columns: [
      reportColumn.code("product_code", "Kod"),
      PRODUCT_COLUMN,
      reportColumn.text("type_name", "Tür"),
      quantity("quantity", "Eldeki"),
      quantity("held", "Karantina ve bloke"),
      quantity("critical", "Kritik seviye"),
      reportColumn.text("level_name", "Durum"),
      reportColumn.money("value", "Değer", TRY),
    ],
    filters: [
      reportFilter.choice("level", "Durum", {
        column: "level",
        options: LEVELS,
      }),
      PRODUCT_FILTER,
    ],
    groupings: [{ key: "type", label: "Türe göre", columns: ["type_name"] }],
    sort: { key: "product", direction: "asc" },
  }),
  defineReport({
    id: "stock.differences",
    group: "stock",
    title: "Sayım farkları ve imhalar",
    description:
      "Sayımda eksik ve fazla çıkan, imha edilen mal, değeriyle. Sonraki bir gün geri alınan, o gün ters yazılır.",
    keywords: "sayım eksik fazla hurda imha",
    source: `SELECT m.id AS id, m.date AS day, ${PRODUCT_SQL}, IFNULL(l.lot_no, '') AS lot, w.name AS warehouse,
        m.kind AS kind, ${labelSql("m.kind", DIFFERENCES)} AS kind_name, IFNULL(r.name, '') AS reason,
        CASE WHEN m.reverses_id IS NULL THEN m.note ELSE 'Geri alındı' END AS note,
        m.direction * m.quantity AS quantity,
        m.direction * CAST(ROUND(1.0 * m.quantity * m.unit_cost / 1000000) AS INTEGER) AS value
      FROM stock_movement m JOIN product_variant v ON v.id = m.variant_id JOIN product_product p ON p.id = v.product_id
      ${UNIT_JOIN} JOIN stock_warehouse w ON w.id = m.warehouse_id LEFT JOIN stock_lot l ON l.id = m.lot_id
      LEFT JOIN stock_reason r ON r.id = m.reason_id
      WHERE m.kind IN ('scrap', 'count_shortage', 'count_surplus')
        AND ${COUNTED_MOVEMENT}`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      PRODUCT_COLUMN,
      reportColumn.code("lot", "Lot"),
      reportColumn.text("warehouse", "Depo"),
      reportColumn.text("kind_name", "Tür"),
      reportColumn.text("reason", "Neden"),
      quantity("quantity", "Miktar"),
      reportColumn.money("value", "Değer", TRY),
      reportColumn.text("note", "Not"),
    ],
    filters: [
      reportFilter.period("day", { default: "month" }),
      reportFilter.choice("kind", "Tür", {
        column: "kind",
        options: DIFFERENCES,
      }),
      PRODUCT_FILTER,
    ],
    groupings: [
      { key: "kind", label: "Türe göre", columns: ["kind_name"] },
      { key: "product", label: "Ürüne göre", columns: ["product"] },
    ],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "purchasing.needs",
    group: "stock",
    title: "Malzeme ihtiyacı",
    description:
      "Açık emirler ve kritik seviye için eksik kalan malzeme, son tedarikçisiyle.",
    keywords: "eksik sipariş satın alma",
    // The very list of Satın alma › İhtiyaçlar.
    source: () => ({
      sql: `SELECT p.id AS id, ${PRODUCT_SQL}, n.value ->> 'forOrders' AS for_orders, n.value ->> 'critical' AS critical,
        n.value ->> 'inStock' AS in_stock, n.value ->> 'inQuarantine' AS held, n.value ->> 'onTheWay' AS coming,
        n.value ->> 'toOrder' AS missing, IFNULL(n.value ->> 'supplierName', '') AS supplier
      FROM json_each(?) n JOIN product_product p ON p.id = n.value ->> 'product' ${UNIT_JOIN}`,
      params: [JSON.stringify(needs())],
    }),
    rowKey: "id",
    columns: [
      reportColumn.code("product_code", "Kod"),
      PRODUCT_COLUMN,
      quantity("for_orders", "Emirler için"),
      quantity("critical", "Kritik seviye"),
      quantity("in_stock", "Kullanılabilir"),
      quantity("held", "Karantinada"),
      quantity("coming", "Yolda"),
      quantity("missing", "Alınacak"),
      reportColumn.text("supplier", "Son tedarikçi", {
        sort: "supplier",
        width: 26,
      }),
    ],
    filters: [PRODUCT_FILTER],
    groupings: [
      { key: "supplier", label: "Tedarikçiye göre", columns: ["supplier"] },
    ],
    sort: { key: "product", direction: "asc" },
  }),
  defineReport({
    id: "trace.lots",
    group: "stock",
    title: "Lot izlenebilirliği",
    description:
      "Hangi lot hangi emirde kullanıldı, hangi mamul lotu oldu ve kime sevk edildi. Sonraki bir gün geri alınan, o gün düşülür.",
    keywords: "soy ağacı izleme müşteri hammadde",
    source: `SELECT m.id AS id, m.date AS day, ${PRODUCT_SQL}, IFNULL(l.lot_no, '') AS lot, lower(IFNULL(l.lot_no, '')) AS lot_search,
        -m.direction * m.quantity AS quantity, t.code AS order_code, q.name AS made, IFNULL(z.lot_no, '') AS made_lot,
        IFNULL((SELECT group_concat(DISTINCT c.name) FROM stock_movement s
          JOIN commercialdocument_document d ON d.id = s.source_id AND d.type = 'sales_dispatch'
          JOIN party_account a ON a.id = d.account_id JOIN party_contact c ON c.id = a.contact_id
          WHERE s.lot_id = z.id AND s.reverses_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM stock_movement y WHERE y.reverses_id = s.id)), '') AS customers
      FROM ${POSTED} AND m.kind = 'production_issue'
      JOIN mfg_work_order t ON t.id = g.work_order_id JOIN product_product q ON q.id = t.product_id
      LEFT JOIN stock_lot z ON z.id = t.output_lot_id LEFT JOIN stock_lot l ON l.id = m.lot_id
      JOIN product_variant v ON v.id = m.variant_id JOIN product_product p ON p.id = v.product_id ${UNIT_JOIN}
      WHERE g.kind = 'issue' AND ${COUNTED_MOVEMENT}`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Çekildi"),
      { ...PRODUCT_COLUMN, label: "Malzeme" },
      reportColumn.code("lot", "Malzeme lotu"),
      quantity("quantity", "Miktar"),
      reportColumn.code("order_code", "Üretim emri"),
      reportColumn.text("made", "Mamul", { width: 26 }),
      reportColumn.code("made_lot", "Mamul lotu"),
      reportColumn.text("customers", "Sevk edildi", { width: 30 }),
    ],
    filters: [
      reportFilter.period("day", { label: "Çekildi" }),
      { key: "lot", label: "Malzeme lotu", type: "text", column: "lot" },
      {
        key: "made_lot",
        label: "Mamul lotu",
        type: "text",
        column: "made_lot",
      },
      { ...PRODUCT_FILTER, label: "Malzeme" },
    ],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "trace.recalls",
    group: "stock",
    title: "Geri çağırma dökümü",
    description:
      "Her geri çağırmada etkilenen lotlar, durumları, eldeki miktarı.",
    keywords: "bloke sorunlu lot",
    source: `SELECT r.id || l.id AS id, r.code AS recall, report_day(r.opened_at) AS day, r.reason, l.lot_no AS lot,
        ${PRODUCT_SQL}, ${LOT_HELD} AS quantity, ${labelSql("l.status", LOT_STATE_OPTIONS)} AS state_name,
        report_day(r.closed_at) AS closed_on, r.resolution
      FROM mfg_recall r JOIN json_each(r.result_json, '$.lots') x JOIN stock_lot l ON l.id = x.value ->> 'id'
      JOIN product_product p ON p.id = l.product_id ${UNIT_JOIN} WHERE r.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      reportColumn.code("recall", "Geri çağırma"),
      reportColumn.day("day", "Açıldı"),
      reportColumn.text("reason", "Neden", { width: 26 }),
      PRODUCT_COLUMN,
      reportColumn.code("lot", "Lot"),
      quantity("quantity", "Eldeki"),
      reportColumn.text("state_name", "Lotun durumu"),
      reportColumn.day("closed_on", "Kapandı"),
      reportColumn.text("resolution", "Çözüm"),
    ],
    filters: [reportFilter.period("day", { label: "Açıldı" })],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "outsourcing.jobs",
    group: "stock",
    title: "Fasondaki işler",
    description:
      "Firmalara gönderilen işler: dönen, kalan, beklenen gün ve gecikme.",
    keywords: "fason dönüş geciken firma",
    source: () => ({
      sql: `SELECT *, CASE WHEN status IN ('sent', 'partly_returned') THEN MAX(0, sent - good - scrap) ELSE 0 END AS remaining,
          CASE WHEN status IN ('sent', 'partly_returned') AND expected_on < ?
            THEN CAST(julianday(?) - julianday(expected_on) AS INTEGER) ELSE 0 END AS late_days
        FROM (SELECT j.id AS id, j.code, c.name AS vendor, c.name_sort AS vendor_sort, c.search AS account_search,
            t.code AS order_code, ${PRODUCT_SQL}, o.name AS operation, j.sent_qty AS sent, j.sent_on, j.expected_on, j.status,
            ${labelSql("j.status", OUTSOURCE_STATUS_OPTIONS)} AS status_name,
            (SELECT IFNULL(SUM(g.qty), 0) FROM mfg_operation_log g WHERE g.outsource_id = j.id AND g.event = 'good'
              AND ${STANDS_SQL}) AS good,
            (SELECT IFNULL(SUM(g.qty), 0) FROM mfg_operation_log g WHERE g.outsource_id = j.id AND g.event = 'scrap'
              AND ${STANDS_SQL}) AS scrap
          FROM mfg_outsource j JOIN mfg_wo_operation o ON o.id = j.operation_id
          JOIN mfg_work_order t ON t.id = o.work_order_id JOIN product_product p ON p.id = t.product_id ${UNIT_JOIN}
          JOIN party_account a ON a.id = j.vendor_id JOIN party_contact c ON c.id = a.contact_id
          WHERE j.deleted_at IS NULL)`,
      params: [today(), today()],
    }),
    rowKey: "id",
    columns: [
      reportColumn.code("code", "Fason"),
      reportColumn.text("vendor", "Firma", { sort: "vendor_sort", width: 26 }),
      reportColumn.code("order_code", "Üretim emri"),
      PRODUCT_COLUMN,
      reportColumn.text("operation", "Operasyon"),
      quantity("sent", "Gönderilen"),
      quantity("good", "Sağlam dönen"),
      quantity("scrap", "Fire"),
      quantity("remaining", "Kalan"),
      reportColumn.day("sent_on", "Gönderim"),
      reportColumn.day("expected_on", "Beklenen"),
      reportColumn.integer("late_days", "Gecikme (gün)", "max"),
      reportColumn.text("status_name", "Durum"),
    ],
    filters: [
      reportFilter.choice("status", "Durum", {
        column: "status",
        options: OUTSOURCE_STATUS_OPTIONS,
      }),
      reportFilter.account({ label: "Firma" }),
    ],
    groupings: [{ key: "vendor", label: "Firmaya göre", columns: ["vendor"] }],
    sort: { key: "sent_on", direction: "desc" },
  }),
];

export { stockReports };
