import type { Qty4 } from "@handijitcom/decimal";
import type {
  LocationId,
  LotId,
  MovementInput,
  ReasonId,
  WarehouseId,
} from "@handijitcom/domain-stock";

import { refuse } from "./kit";
import { ONE } from "./recipes";
import type { MfgWorld, ProductHead } from "./world";

/** The stock movement kinds the engine adds to domain-stock's own. */
const PRODUCTION_KINDS = {
  /** Material taken to an order. */
  production_issue: { costed: false, direction: -1 },
  /** Goods an order made: they come in at what they should cost. */
  production_output: { costed: true, direction: 1 },
} as const;

/** The quantity as a sentence writes it: 1,5 kg. */
const said = (quantity: number, { unit }: Pick<ProductHead, "unit">): string =>
  `${(quantity / ONE).toLocaleString("tr-TR", { maximumFractionDigits: 4 })} ${unit}`;

/** Goods leaving: from the named lot and warehouse, else from where they stand. */
type Leaving = {
  readonly head: ProductHead;
  readonly lot: string | null;
  readonly quantity: number;
  /** Null: the product's own warehouse first, then the others. */
  readonly warehouse?: string | null;
  readonly kind: string;
  readonly line?: string | null;
  readonly reason?: string | null;
  readonly note?: string;
};

type Goods = {
  /**
   * The movements that take goods out. A lot must be there; goods without one go below zero in
   * their own warehouse, each with a sentence: a count or a late receipt puts it right.
   */
  readonly leave: (lines: readonly Leaving[]) => {
    readonly movements: readonly MovementInput[];
    readonly warnings: readonly string[];
  };
  /** What there is to use or ship of each product: no quarantined, blocked or past-date lot. */
  readonly usable: (variants: readonly string[]) => ReadonlyMap<string, number>;
  /** The same as an SQL term, for the variant a list's own term names. */
  readonly usableSql: (variant: string) => string;
};

/** The balances that may be used or shipped on a day (`b`, its product `p`, its lot `l`). */
const usableRows = (today: string): string => `stock_balance b
    JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual'
    JOIN product_variant v ON v.id = b.variant_id JOIN product_product p ON p.id = v.product_id
    LEFT JOIN stock_lot l ON l.id = b.lot_key
    WHERE (l.id IS NULL OR (l.status NOT IN ('quarantine', 'blocked')
      AND NOT (p.expiry_kind = 'use_by' AND IFNULL(l.expires_on, '9') < '${today}')))`;

type StandingRow = {
  readonly warehouse: WarehouseId;
  readonly location: string;
  readonly quantity: number;
};

const createGoods = ({
  clock,
  homeOf,
  read,
}: Pick<MfgWorld, "clock" | "homeOf" | "read">): Goods => ({
  leave: (lines) => {
    // What earlier lines of the same paper took is not there for the next.
    const taken = new Map<string, number>();
    /** What went below zero, by product: several lines of a paper are said once. */
    const short = new Map<string, { head: ProductHead; by: number }>();
    const movements = lines.flatMap(
      ({
        head,
        kind,
        line = null,
        lot,
        note = "",
        quantity,
        reason = null,
        warehouse = null,
      }): MovementInput[] => {
        if (head.isLotTracked && lot === null)
          refuse("INVALID", `${head.name} lotla izleniyor: lotunu seçin.`, {
            field: "lot",
          });
        const home = (warehouse as WarehouseId | null) ?? homeOf(head);
        const base = {
          variantId: head.variantId,
          lotId: lot as LotId | null,
          direction: -1 as const,
          kind,
          sourceLineId: line,
          reasonId: reason as ReasonId | null,
          note,
        };
        const standing = read.all<StandingRow>(
          `SELECT b.warehouse_id AS warehouse, b.location_key AS location, b.quantity
            FROM stock_balance b JOIN stock_warehouse w ON w.id = b.warehouse_id
            WHERE b.variant_id = ?1 AND b.lot_key = ?2 AND b.quantity > 0
              AND w.kind <> 'virtual' AND (?4 = 0 OR b.warehouse_id = ?3)
            ORDER BY b.warehouse_id = ?3 DESC, b.quantity DESC, b.location_key`,
          head.variantId,
          lot ?? "",
          home,
          warehouse === null ? 0 : 1
        );
        let left = quantity;
        const parts: MovementInput[] = [];
        for (const row of standing) {
          const key = [head.variantId, lot, row.warehouse, row.location].join();
          const before = taken.get(key) ?? 0;
          const part = Math.min(left, row.quantity - before);
          if (part <= 0) continue;
          taken.set(key, before + part);
          left -= part;
          parts.push({
            ...base,
            warehouseId: row.warehouse,
            locationId: (row.location || null) as LocationId | null,
            quantity: part as Qty4,
          });
        }
        if (left === 0) return parts;
        if (lot !== null)
          refuse(
            "INVALID",
            `${head.name}: bu lottan ${said(quantity - left, head)} var, ${said(quantity, head)} istendi.`,
            {
              field: "quantity",
              details: { reason: "shortage", onHand: quantity - left },
            }
          );
        short.set(head.productId, {
          head,
          by: (short.get(head.productId)?.by ?? 0) + left,
        });
        return [
          ...parts,
          { ...base, warehouseId: home, quantity: left as Qty4 },
        ];
      }
    );
    const warnings = [...short.values()].map(({ by, head }) => {
      const gone = lines
        .filter((line) => line.head.productId === head.productId)
        .reduce((sum, { quantity }) => sum + quantity, 0);
      return `${head.name}: kayıtta ${said(gone - by, head)} vardı, ${said(gone, head)} çıktı; stok ${said(by, head)} eksiye düştü.`;
    });
    return { movements, warnings };
  },
  usable: (variants) =>
    new Map(
      read
        .all<{ variant: string; quantity: number }>(
          `SELECT b.variant_id AS variant, SUM(b.quantity) AS quantity FROM ${usableRows(clock.today())}
            AND b.variant_id IN (SELECT value FROM json_each(?)) GROUP BY b.variant_id`,
          JSON.stringify(variants)
        )
        .map(({ quantity, variant }) => [variant, quantity])
    ),
  usableSql: (variant) =>
    `(SELECT IFNULL(SUM(b.quantity), 0) FROM ${usableRows(clock.today())} AND b.variant_id = ${variant})`,
});

export type { Goods, Leaving };
export { createGoods, PRODUCTION_KINDS, said, usableRows };
