import type { FieldIssue } from "@handijitcom/data";
import type { Qty4 } from "@handijitcom/decimal";
import type {
  RecipeDetail,
  RecipeInput,
  RecordRef,
} from "@handijitcom/domain-manufacturing";
import { isManufacturingError } from "@handijitcom/domain-manufacturing";
import { EngineError } from "@handijitcom/engine-kit";

import { refuse } from "./kit";
import type { MfgWorld, ProductHead } from "./world";

/** How the recipe package names a product and a work centre. */
const PRODUCT_REF = "product.product";
const WORKCENTER_REF = "mfg.workcenter";

const productRef = (id: string): RecordRef => ({ type: PRODUCT_REF, id });

/** One base unit, in `Qty4`. */
const ONE = 10_000 as Qty4;

/** A component as the recipe's form has it. */
type ComponentRow = {
  readonly product: string;
  readonly quantity: number;
  readonly unit?: string | null;
  readonly scrap?: number | null;
  readonly operation?: number | null;
};
/** An operation as the recipe's form has it. */
type OperationRow = {
  readonly name: string;
  readonly workcenter: string;
  readonly setup_minutes?: number | null;
  readonly unit_seconds?: number | null;
};

/** The recipe package's names of what a user fills in, as the recipe's record has them. */
const FIELDS: readonly (readonly [string, string])[] = [
  ["lines", "components"],
  ["operations", "operations"],
  ["validFrom", "valid_from"],
  ["outputQuantity", "output_quantity"],
  ["item", "product"],
];
const fieldName = ({ field, message }: FieldIssue): FieldIssue => ({
  field: FIELDS.find(([theirs]) => field.startsWith(theirs))?.[1] ?? field,
  message,
});

/** Runs a write of the recipe package; its refusal names the record's own fields. */
const inOurWords = <T>(write: () => T): T => {
  try {
    return write();
  } catch (error) {
    if (!isManufacturingError(error)) throw error;
    throw new EngineError(error.message, error.code as "INVALID", {
      fields: error.fields.map(fieldName),
      details: error.details,
    });
  }
};

type RecipeForms = {
  /** A recipe's form as the package takes it. */
  readonly toInput: (form: {
    readonly product: string;
    readonly validFrom: string;
    readonly outputQuantity: number;
    readonly components: readonly ComponentRow[];
    readonly operations: readonly OperationRow[];
  }) => RecipeInput;
  /** A stored revision as its form has it. */
  readonly toRow: (recipe: RecipeDetail) => {
    readonly components: readonly ComponentRow[];
    readonly operations: readonly OperationRow[];
  };
};

/** Recipes between the record's form and `domain-manufacturing`. */
const createRecipeForms = ({
  headsOf,
  read,
}: Pick<MfgWorld, "headsOf" | "read">): RecipeForms => {
  /** Base units in one of the unit a component is written in. */
  const factorOf = (head: ProductHead, unit: string): Qty4 =>
    unit === head.unit
      ? ONE
      : (read.one<{ factor: Qty4 }>(
          `SELECT x.factor FROM product_product_unit x JOIN product_unit u ON u.id = x.unit_id
            WHERE x.product_id = ? AND u.symbol = ? AND x.deleted_at IS NULL`,
          head.productId,
          unit
        )?.factor ??
        refuse(
          "INVALID",
          `${head.name} ${unit} ile ölçülmüyor. ${head.unit} yazın ya da ürün kartına ikinci birimi ekleyin.`,
          { field: "components" }
        ));
  return {
    toInput: ({
      components,
      operations,
      outputQuantity,
      product,
      validFrom,
    }) => {
      const heads = headsOf(components.map((row) => row.product));
      const stations = new Map(
        read
          .all<{ id: string; is_outsource: number }>(
            `SELECT id, is_outsource FROM mfg_workcenter
              WHERE id IN (SELECT value FROM json_each(?))`,
            JSON.stringify(operations.map(({ workcenter }) => workcenter))
          )
          .map((row) => [row.id, row.is_outsource === 1])
      );
      return {
        item: productRef(product),
        validFrom,
        outputQuantity,
        lines: components.map((row) => {
          const head = heads.get(row.product) as ProductHead;
          const unit = row.unit ?? head.unit;
          return {
            item: productRef(row.product),
            quantity: row.quantity,
            unitCode: unit === head.unit ? "" : unit,
            unitFactor: factorOf(head, unit),
            scrapRate: row.scrap ?? 0,
            operationSeq: row.operation ?? null,
          };
        }),
        operations: operations.map((row) => ({
          name: row.name,
          workCenter: { type: WORKCENTER_REF, id: row.workcenter },
          setupMinutes: row.setup_minutes ?? 0,
          unitSeconds: row.unit_seconds ?? 0,
          isOutsourced: stations.get(row.workcenter) as boolean,
        })),
      };
    },
    toRow: ({ lines, operations }) => {
      const heads = headsOf(lines.map(({ item }) => item.id));
      return {
        components: lines.map((line) => ({
          product: line.item.id,
          quantity: line.quantity,
          unit: line.unitCode || (heads.get(line.item.id) as ProductHead).unit,
          scrap: line.scrapRate === 0 ? null : line.scrapRate,
          operation: line.operationSeq,
        })),
        operations: operations.map((row) => ({
          name: row.name,
          workcenter: row.workCenter.id,
          setup_minutes: row.setupMinutes,
          unit_seconds: row.unitSeconds,
        })),
      };
    },
  };
};

export type { ComponentRow, OperationRow, RecipeForms };
export { createRecipeForms, inOurWords, ONE, productRef };
