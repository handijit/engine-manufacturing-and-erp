import { PAPER_SOURCE, PAPER_SQL } from "./papers";
import { POSTING_SOURCE } from "./production/orders";
import type { MfgWorld } from "./world";

/** Backwards: what a lot was made of. Forwards: what it went into. */
type Direction = "back" | "forward";

/** One lot, or goods without one, in a family tree. */
type TraceNode = {
  /** Its place in the tree: the lots on the way to it. */
  readonly path: string;
  readonly level: number;
  /** The lot it hangs on; null for the lot asked for. */
  readonly beside: string | null;
  /** The work order that joins it to the one before; null for the lot asked for. */
  readonly order: string | null;
  readonly orderCode: string | null;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly state: string | null;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  /** What the order took of it, or made of it. */
  readonly quantity: number | null;
};
/** Goods of a lot that left for a customer. */
type TraceShipment = {
  readonly lot: string;
  readonly lotNo: string;
  readonly shipment: string;
  readonly number: string;
  readonly date: string;
  readonly contact: string;
  readonly contactName: string;
  readonly quantity: number;
  readonly unit: string;
};

type Trace = {
  readonly tree: (
    lot: string,
    direction: Direction,
    depth: number
  ) => readonly TraceNode[];
  /** Every lot a lot went into, itself first. */
  readonly forwardLots: (lot: string) => readonly string[];
  readonly shipmentsOf: (lots: readonly string[]) => readonly TraceShipment[];
};

/** As deep as a recipe may go: a recipe that holds itself is refused, so a tree always ends. */
const DEEPEST = 50;

const TAKEN = `mfg_posting g JOIN stock_movement m ON m.source_type = '${POSTING_SOURCE}' AND m.source_id = g.id`;
const CARD = `p.id AS product, p.name, u.symbol AS unit`;
const CARD_JOIN = `JOIN product_unit u ON u.id = p.base_unit_id`;
/** The lots asked for with, for each, what stands beside it on the other side of an order. */
const NEXT: Readonly<Record<Direction, string>> = {
  back: `SELECT m.lot_id AS lot, l.lot_no AS lotNo, l.status AS state, w.output_lot_id AS beside,
      w.id AS "order", w.code AS orderCode, ${CARD}, SUM(m.quantity) AS quantity
    FROM mfg_work_order w JOIN ${TAKEN} AND g.work_order_id = w.id
    JOIN product_variant v ON v.id = m.variant_id JOIN product_product p ON p.id = v.product_id
    ${CARD_JOIN} LEFT JOIN stock_lot l ON l.id = m.lot_id
    WHERE w.output_lot_id IN (SELECT value FROM json_each(?)) AND w.deleted_at IS NULL
      AND g.kind = 'issue' AND g.reversed_at IS NULL
    GROUP BY w.id, v.id, m.lot_id ORDER BY w.code, p.name_sort, l.lot_key`,
  forward: `SELECT w.output_lot_id AS lot, l.lot_no AS lotNo, l.status AS state, m.lot_id AS beside,
      w.id AS "order", w.code AS orderCode, ${CARD},
      (SELECT SUM(o.quantity) FROM mfg_posting h JOIN stock_movement o
        ON o.source_type = '${POSTING_SOURCE}' AND o.source_id = h.id
        WHERE h.work_order_id = w.id AND h.kind = 'output' AND h.reversed_at IS NULL) AS quantity
    FROM stock_movement m JOIN mfg_posting g ON g.id = m.source_id AND g.kind = 'issue' AND g.reversed_at IS NULL
    JOIN mfg_work_order w ON w.id = g.work_order_id JOIN product_product p ON p.id = w.product_id
    ${CARD_JOIN} LEFT JOIN stock_lot l ON l.id = w.output_lot_id
    WHERE m.lot_id IN (SELECT value FROM json_each(?)) AND m.source_type = '${POSTING_SOURCE}'
    GROUP BY w.id, m.lot_id ORDER BY w.code`,
};

type NextRow = Omit<TraceNode, "level" | "path">;

/** The family tree of a lot, read from what the work orders took and made. */
const createTrace = ({ read }: Pick<MfgWorld, "read">): Trace => {
  const next = (lots: readonly string[], direction: Direction): NextRow[] =>
    read.all<NextRow>(NEXT[direction], JSON.stringify(lots));
  return {
    tree: (lot, direction, depth) => {
      const root = read.one<TraceNode>(
        `SELECT l.id AS path, 0 AS level, NULL AS beside, NULL AS "order", NULL AS orderCode, l.id AS lot, l.lot_no AS lotNo,
            l.status AS state, ${CARD}, NULL AS quantity
          FROM stock_lot l JOIN product_product p ON p.id = l.product_id ${CARD_JOIN} WHERE l.id = ?`,
        lot
      ) as TraceNode;
      const nodes: TraceNode[] = [root];
      let edge: readonly TraceNode[] = [root];
      for (let level = 1; level <= depth && edge.length > 0; level += 1) {
        const rows = next(
          [...new Set(edge.map((node) => node.lot as string))],
          direction
        );
        const found = edge.flatMap((node) =>
          rows
            .filter(({ beside }) => beside === node.lot)
            .map((row) => ({
              ...row,
              level,
              path: `${node.path}/${row.lot ?? `${row.order as string}:${row.product}`}`,
            }))
        );
        nodes.push(...found);
        edge = found.filter((node) => node.lot !== null);
      }
      return nodes;
    },
    forwardLots: (lot) => {
      const known = new Set([lot]);
      let edge: string[] = [lot];
      for (let level = 0; level < DEEPEST && edge.length > 0; level += 1) {
        edge = next(edge, "forward").flatMap(({ lot: into }) =>
          into === null || known.has(into) ? [] : [into]
        );
        for (const each of edge) known.add(each);
      }
      return [...known];
    },
    shipmentsOf: (lots) =>
      read.all<TraceShipment>(
        `SELECT m.lot_id AS lot, l.lot_no AS lotNo, t.id AS shipment, t.number, t.date, c.id AS contact,
            c.name AS contactName, SUM(m.quantity) AS quantity, u.symbol AS unit
          FROM stock_movement m JOIN commercialdocument_document t ON t.id = m.source_id AND t.type = 'sales_dispatch'
          JOIN party_account a ON a.id = t.account_id JOIN party_contact c ON c.id = a.contact_id
          JOIN stock_lot l ON l.id = m.lot_id JOIN product_product p ON p.id = l.product_id ${CARD_JOIN}
          WHERE m.lot_id IN (SELECT value FROM json_each(?)) AND m.source_type = '${PAPER_SOURCE}'
            AND m.reverses_id IS NULL AND NOT ${PAPER_SQL.isCancelled}
          GROUP BY m.lot_id, t.id ORDER BY t.date DESC, t.number DESC, l.lot_key`,
        JSON.stringify(lots)
      ),
  };
};

export type { Trace, TraceNode, TraceShipment };
export { createTrace, DEEPEST };
