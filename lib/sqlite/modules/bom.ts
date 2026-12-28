import { sortKeyTr } from "@handijitcom/tr";
import { RECIPE, WORKCENTER } from "@handijitcom/engine-manufacturing-and-erp";
import type {
  Recipe,
  RecipeDetail,
  RecipeState,
} from "@handijitcom/domain-manufacturing";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
  tableRecord,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { freeCode, IN, refuse } from "../kit";
import { createRecipeForms, inOurWords, productRef } from "../recipes";
import type { ComponentRow, OperationRow } from "../recipes";
import { MFG_TABLE } from "../schema";
import type { MfgWorld, ProductHead } from "../world";

const revision = z.object({ id: IN.id, version: IN.version });

const componentInput = z.object({
  product: IN.id,
  quantity: IN.quantity,
  unit: z.string().max(20).nullish(),
  scrap: z.number().int().min(0).max(10_000).nullish(),
  operation: z.number().int().min(1).max(100).nullish(),
});
const operationInput = z.object({
  name: z.string().trim().min(1, "Operasyonun adını yazın."),
  workcenter: IN.id,
  setup_minutes: z.number().int().min(0).nullish(),
  unit_seconds: z.number().int().min(0).nullish(),
});

/** `bom`: the work centres, and the recipes with their revisions. */
const bomModule = (world: MfgWorld): OperationTable => {
  const { clock, data, headsOf, nextCode, operations, read, recipes, record } =
    world;

  // --- İş istasyonu -----------------------------------------------------------------------
  const stations = world.store("workcenter");
  const workcenters = tableRecord(data, {
    table: MFG_TABLE.workcenter,
    select: `t.code, t.name, t.hourly_rate, t.daily_minutes, t.is_outsource, t.active,
      (SELECT COUNT(*) FROM mfg_wo_operation o WHERE o.workcenter_id = t.id
        AND o.status IN ('ready', 'running', 'paused') AND o.deleted_at IS NULL) AS waiting`,
    booleans: ["is_outsource", "active"],
    sorts: {
      code: "t.code_key",
      name: "t.name_sort",
      hourly_rate: "t.hourly_rate",
    },
    filters: { active: "t.active" },
    name: "t.name_sort",
    keys: { code: "code_key" },
    write: ({ previous, value }) => ({
      ...freeCode(
        stations,
        textOf(value("code")).trim() || nextCode("workcenter", "IST"),
        previous?.id
      ),
      name: value("name"),
      name_sort: sortKeyTr(value("name") as string),
      hourly_rate: value("hourly_rate"),
      daily_minutes: value("daily_minutes"),
      is_outsource: value("is_outsource") === true ? 1 : 0,
      active: value("active") === false ? 0 : 1,
    }),
    canRemove: ({ id }) => {
      if (
        read.one(
          // A recipe or a draft that was removed leaves its operations: only one that is there counts.
          `SELECT 1 FROM manufacturing_operation p JOIN manufacturing_recipe r ON r.id = p.recipe_id
              WHERE p.work_center_id = ?1 AND p.deleted_at IS NULL AND r.deleted_at IS NULL
            UNION ALL SELECT 1 FROM mfg_wo_operation p JOIN mfg_work_order o ON o.id = p.work_order_id
              WHERE p.workcenter_id = ?1 AND p.deleted_at IS NULL AND o.deleted_at IS NULL
            UNION ALL SELECT 1 FROM mfg_equipment WHERE workcenter_id = ?1 AND deleted_at IS NULL
            LIMIT 1`,
          id
        ) !== undefined
      )
        refuse(
          "WRONG_STATUS",
          "Bu istasyon reçetede, üretim emrinde ya da bir makinede geçiyor, silinemez. Kullanımda işaretini kaldırın."
        );
    },
  });

  // --- Reçete -----------------------------------------------------------------------------
  const { toInput, toRow } = createRecipeForms(world);
  const rowOf = (recipe: Recipe, { name }: ProductHead) => ({
    id: recipe.id,
    version: recipe.version,
    created_at: recipe.createdAt,
    updated_at: recipe.updatedAt,
    deleted_at: null,
    product: recipe.item.id,
    product_name: name,
    revision: recipe.revision,
    state: recipe.state,
    valid_from: recipe.validFrom,
    output_quantity: recipe.outputQuantity,
    component_count: recipe.lineCount,
    operation_count: recipe.operationCount,
  });
  const cardOf = (recipe: RecipeDetail) => ({
    ...rowOf(recipe, world.headOf(recipe.item.id)),
    ...toRow(recipe),
    is_used: recipe.isUsed,
  });
  const find = (id: string): RecipeDetail | null =>
    read.one(
      "SELECT 1 FROM manufacturing_recipe WHERE id = ? AND deleted_at IS NULL",
      id
    ) === undefined
      ? null
      : recipes.get(id);
  const boms: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const states = (filters.state ?? []) as readonly RecipeState[];
      const products = (filters.product ?? []) as readonly string[];
      const found = recipes
        .list()
        .filter(
          ({ item, state }) =>
            (states.length === 0 || states.includes(state)) &&
            (products.length === 0 || products.includes(item.id))
        );
      const heads = headsOf([...new Set(found.map(({ item }) => item.id))]);
      const named = found.map((recipe) => ({
        recipe,
        head: heads.get(recipe.item.id) as ProductHead,
      }));
      const wanted = search.toLocaleLowerCase("tr-TR");
      const rows = named
        .filter(({ head }) =>
          `${head.code} ${head.name}`
            .toLocaleLowerCase("tr-TR")
            .includes(wanted)
        )
        // The newest revision of a product comes first, whichever way the products go.
        .sort(
          (a, b) =>
            a.head.name.localeCompare(b.head.name, "tr") *
              (sort.direction === "desc" ? -1 : 1) ||
            a.recipe.item.id.localeCompare(b.recipe.item.id) ||
            b.recipe.revision - a.recipe.revision
        );
      return {
        rows: rows
          .slice(offset, offset + limit)
          .map(({ head, recipe }) => rowOf(recipe, head)),
        total: rows.length,
      };
    },
    get: (id) => {
      const recipe = find(id);
      return recipe === null ? null : cardOf(recipe);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      return inOurWords(
        () =>
          recipes.save({
            ...(id === null ? {} : { id, version: version as number }),
            ...toInput({
              product: value("product") as string,
              validFrom: value("valid_from") as string,
              outputQuantity: value("output_quantity") as number,
              components: value("components") as readonly ComponentRow[],
              operations: (value("operations") ??
                []) as readonly OperationRow[],
            }),
          }).id
      );
    },
    remove: ({ id, version }) => {
      // A released order froze it already; a draft still reads it.
      const waiting = read.one<{ readonly code: string }>(
        `SELECT code FROM mfg_work_order
          WHERE bom_revision_id = ? AND status = 'draft' AND deleted_at IS NULL LIMIT 1`,
        id
      );
      if (waiting !== undefined)
        refuse(
          "WRONG_STATUS",
          `${waiting.code} taslağı bu reçeteyle açılmış, reçete silinemez. Önce taslağı silin.`
        );
      recipes.remove({ id, version });
    },
    restore: ({ id, version }) => cardOf(recipes.restore({ id, version })),
  };
  const need = (id: string): RecipeDetail =>
    find(id) ?? refuse("NOT_FOUND", "Reçete bulunamadı.");

  return {
    ...record(WORKCENTER as never, workcenters),
    ...record(RECIPE as never, boms),
    ...operationTable(operations, "bom", {
      "bom.bom.newRevision": operation({
        input: z.object({ id: IN.id, validFrom: IN.day.optional() }),
        undo: "Yeni sürüm",
        run: ({ id, validFrom = clock.today() }) => {
          need(id);
          return { id: recipes.revise({ id, validFrom }).id };
        },
      }),
      "bom.bom.activate": operation({
        input: revision,
        undo: "Reçeteyi yürürlüğe alma",
        run: ({ id, version }) => {
          need(id);
          const { state } = inOurWords(() => recipes.activate({ id, version }));
          return { state };
        },
      }),
      /** What is wrong in the recipe in force, put right at once: its next revision, in force today. */
      "bom.bom.correct": operation({
        input: z.object({
          id: IN.id,
          output_quantity: IN.quantity,
          components: z
            .array(componentInput)
            .min(1, "Bileşen ekleyin.")
            .max(500),
          operations: z.array(operationInput).max(100).default([]),
        }),
        undo: "Reçeteyi düzeltme",
        run: ({ id, ...values }) => {
          const { item } = need(id);
          const validFrom = clock.today();
          const next = recipes.revise({ id, validFrom });
          return inOurWords(() => {
            const { version } = recipes.save({
              id: next.id,
              version: next.version,
              ...toInput({
                product: item.id,
                validFrom,
                outputQuantity: values.output_quantity,
                components: values.components,
                operations: values.operations,
              }),
            });
            recipes.activate({ id: next.id, version });
            return { id: next.id };
          });
        },
      }),
      "bom.explode": operation({
        input: z.object({
          product: IN.id.optional(),
          recipe: IN.id.optional(),
          quantity: IN.quantity,
        }),
        run: ({ product, quantity, recipe }) => {
          const { nodes, totals } = inOurWords(() =>
            recipes.explode({
              quantity,
              ...(product === undefined ? {} : { item: productRef(product) }),
              ...(recipe === undefined ? {} : { recipeId: recipe }),
            })
          );
          const heads = headsOf([...new Set(nodes.map(({ item }) => item.id))]);
          const named = (id: string) => {
            const { code, name, type, unit } = heads.get(id) as ProductHead;
            return { product: id, code, name, type, unit };
          };
          return {
            nodes: nodes.map((node) => ({
              ...named(node.item.id),
              level: node.level,
              parent: node.parent,
              quantity: node.quantity,
            })),
            totals: totals.map((total) => ({
              ...named(total.item.id),
              quantity: total.quantity,
              isMade: total.isMade,
            })),
          };
        },
      }),
    }),
  };
};

export { bomModule };
