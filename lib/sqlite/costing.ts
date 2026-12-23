import { requiredQuantity } from "@handijitcom/domain-manufacturing";
import type { RecipeDetail } from "@handijitcom/domain-manufacturing";
import { mulDiv } from "@handijitcom/decimal";
import type { Pct2 } from "@handijitcom/decimal";
import { SETTING } from "@handijitcom/engine-manufacturing-and-erp";

import { ONE, productRef } from "./recipes";
import type { MfgWorld, ProductHead } from "./world";

const HUNDRED_PERCENT = 10_000;
/** `Price4` in one kuruş. */
const PER_KURUS = 100;
const SECONDS_PER_HOUR = 3_600;

/** What one base unit of a product costs to make, in `Price4`. */
type Cost = {
  readonly material: number;
  readonly conversion: number;
  readonly overhead: number;
  readonly total: number;
};
type StandardCost = Cost & { readonly recipe: string };

type Costing = {
  /** Genel gider over a material and a conversion amount. */
  readonly withOverhead: (material: number, conversion: number) => Cost;
  /** A bought product's cost: its last purchase price or the stock's average, by the setting. */
  readonly priceOf: (head: ProductHead) => number;
  /** What a product should cost by its recipe in force; null for one that has none. */
  readonly standardOf: (product: string) => StandardCost | null;
  /** Keeps every made product's standard cost for the lists; answers how many there are. */
  readonly keepStandards: () => number;
  /** The same by one revision, whether it is still in force or not. */
  readonly recipeCostOf: (recipe: string) => StandardCost;
  /** The same for any product: a bought one at its price. */
  readonly unitCostOf: (product: string) => number;
};

/** What a station's time costs, in `Price4`: its rate is of an hour, in kuruş. */
const timeCost = (seconds: number, hourlyRate: number): number =>
  mulDiv(seconds, hourlyRate * PER_KURUS, SECONDS_PER_HOUR);

/** The cost rules (engine document 5.2, `costing.*`). */
const createCosting = ({
  clock,
  data,
  headOf,
  read,
  recipes,
  settings,
  stock,
}: Pick<
  MfgWorld,
  "clock" | "data" | "headOf" | "read" | "recipes" | "settings" | "stock"
>): Costing => {
  const withOverhead: Costing["withOverhead"] = (material, conversion) => {
    const overhead = mulDiv(
      material + conversion,
      settings.read(SETTING.overheadRate) as Pct2,
      HUNDRED_PERCENT
    );
    return {
      material,
      conversion,
      overhead,
      total: material + conversion + overhead,
    };
  };
  const priceOf: Costing["priceOf"] = ({ purchasePrice, variantId }) => {
    const average = stock.averageCost(variantId);
    const last = purchasePrice ?? 0;
    return settings.read(SETTING.costPrice) === "average"
      ? average || last
      : last || average;
  };
  const rateOf = (station: string): number =>
    (
      read.one<{ rate: number }>(
        "SELECT hourly_rate AS rate FROM mfg_workcenter WHERE id = ?",
        station
      ) as { rate: number }
    ).rate;

  /** The products met so far: a component is worked out once, however often it is used. */
  type Known = Map<string, StandardCost | null>;
  const byRecipe = (recipe: RecipeDetail, known: Known): StandardCost => {
    const made = recipe.outputQuantity;
    let material = 0;
    for (const line of recipe.lines)
      material += mulDiv(
        requiredQuantity(line, made, made),
        unitCost(line.item.id, known),
        ONE
      );
    let conversion = 0;
    for (const { setupMinutes, unitSeconds, workCenter } of recipe.operations)
      conversion += timeCost(
        setupMinutes * 60 + mulDiv(unitSeconds, made, ONE),
        rateOf(workCenter.id)
      );
    return {
      ...withOverhead(
        mulDiv(material, ONE, made),
        mulDiv(conversion, ONE, made)
      ),
      recipe: recipe.id,
    };
  };
  const standard = (product: string, known: Known): StandardCost | null => {
    const met = known.get(product);
    if (met !== undefined) return met;
    const recipe = recipes.forItem(productRef(product));
    const cost = recipe === null ? null : byRecipe(recipe, known);
    known.set(product, cost);
    return cost;
  };
  const unitCost = (product: string, known: Known): number =>
    standard(product, known)?.total ?? priceOf(headOf(product));
  return {
    withOverhead,
    priceOf,
    standardOf: (product) => standard(product, new Map()),
    keepStandards: () => {
      const known: Known = new Map();
      const made = read
        .all<{ product: string }>(
          "SELECT DISTINCT item_id AS product FROM manufacturing_recipe WHERE deleted_at IS NULL"
        )
        .flatMap(({ product }) => {
          const cost = standard(product, known);
          return cost === null ? [] : [{ product, cost }];
        });
      data.db.prepare("DELETE FROM mfg_standard_cost").run();
      const keep = data.db.prepare(
        `INSERT INTO mfg_standard_cost
          (product_id, material, conversion, overhead, total, bom_revision_id, computed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const { cost, product } of made)
        keep.run(
          product,
          cost.material,
          cost.conversion,
          cost.overhead,
          cost.total,
          cost.recipe,
          clock.now()
        );
      return made.length;
    },
    recipeCostOf: (recipe) => byRecipe(recipes.get(recipe), new Map()),
    unitCostOf: (product) => unitCost(product, new Map()),
  };
};

export type { Cost, Costing, StandardCost };
export { createCosting, timeCost };
