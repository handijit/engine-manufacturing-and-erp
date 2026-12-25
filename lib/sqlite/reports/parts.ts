import { reportColumn, reportFilter } from "@handijitcom/report";
import type { ReportColumn, ReportFilter } from "@handijitcom/report";

/** What the engine works out itself, read again each time a report is opened. */
type ReportAnswers = {
  /** The company's day: a report of what is there now counts to it. */
  readonly today: () => string;
  /** The rows of Satın alma › İhtiyaçlar. */
  readonly needs: () => unknown;
  /** What each order in the works cost so far, by its id. */
  readonly openCosts: () => Readonly<Record<string, unknown>>;
  /** Every service plan with where it stands today. */
  readonly servicePlans: () => readonly unknown[];
};

const TRY = { currency: "TRY" } as const;

/** The product of a row, as every report names it, over `p` and its unit `u`. */
const PRODUCT_SQL = `p.code AS product_code, p.name AS product, p.name_sort AS product_sort,
  p.search AS product_search, u.symbol AS unit`;
const UNIT_JOIN = "JOIN product_unit u ON u.id = p.base_unit_id";
const PRODUCT_COLUMN = reportColumn.text("product", "Ürün", {
  sort: "product_sort",
  width: 30,
});
const PRODUCT_FILTER: ReportFilter = {
  ...reportFilter.account({ label: "Ürün", column: "product_search" }),
  key: "product",
};

/** A quantity in the row's own unit; a group adds up those of one unit. */
const quantity = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "quantity",
  unit: { field: "unit" },
  aggregate: "sum",
  sort: true,
});

/** A line of the stations' ledger (`g`) that was not taken back and takes none back itself. */
const STANDS_SQL = `g.reverses_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM mfg_operation_log r WHERE r.reverses_id = g.id)`;
/** The operation of a line of the ledger, its order, its station and its product. */
const EVENT_JOIN = `JOIN mfg_wo_operation o ON o.id = g.operation_id
  JOIN mfg_work_order t ON t.id = o.work_order_id JOIN mfg_workcenter w ON w.id = o.workcenter_id
  JOIN product_product p ON p.id = t.product_id ${UNIT_JOIN}`;
/** The name of the person `staff` is, blank when nobody was named. */
const staffName = (staff: string): string =>
  `IFNULL((SELECT c.name FROM employee_staff e JOIN party_contact c ON c.id = e.contact_id
    WHERE e.id = ${staff}), '')`;

/** A `Price4` as money. */
const inKurus = (price: string): string =>
  `CAST(ROUND(${price} / 100.0) AS INTEGER)`;
/** Whole minutes from one instant to a later one. */
const minutesSql = (from: string, to: string): string =>
  `CAST(ROUND((julianday(${to}) - julianday(${from})) * 1440) AS INTEGER)`;

export type { ReportAnswers };
export {
  EVENT_JOIN,
  inKurus,
  minutesSql,
  PRODUCT_COLUMN,
  PRODUCT_FILTER,
  PRODUCT_SQL,
  quantity,
  staffName,
  STANDS_SQL,
  TRY,
  UNIT_JOIN,
};
