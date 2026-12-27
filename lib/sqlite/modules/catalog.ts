import {
  PRODUCT,
  labelOf,
  PRODUCT_TYPE_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { ProductType } from "@handijitcom/engine-manufacturing-and-erp";
import type { Qty4 } from "@handijitcom/decimal";
import type {
  ExpiryKind,
  GroupId,
  ProductDetail,
  ProductId,
  ProductInput,
} from "@handijitcom/domain-product";
import { productRecord } from "@handijitcom/domain-product/sqlite";
import type { ProductRecordChange } from "@handijitcom/domain-product/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { marks, refuse } from "../kit";
import { hit } from "../world";
import type { MfgWorld } from "../world";

/** The papers a product may stand on: such a card is put out of use, not removed. */
const PAPERS = [
  {
    name: "reçete",
    sql: `SELECT 1 FROM manufacturing_recipe WHERE item_id = ?1 AND deleted_at IS NULL
      UNION ALL SELECT 1 FROM manufacturing_recipe_line l JOIN manufacturing_recipe r ON r.id = l.recipe_id
        WHERE l.item_id = ?1 AND l.deleted_at IS NULL AND r.deleted_at IS NULL`,
  },
  {
    name: "üretim emri",
    sql: "SELECT 1 FROM mfg_work_order WHERE product_id = ?1 AND deleted_at IS NULL",
  },
  {
    name: "sipariş ya da sevk",
    // A draft that was removed leaves its lines: only a document that is there names a card.
    sql: `SELECT 1 FROM product_variant v CROSS JOIN commercialdocument_line l ON l.item_id = v.id
      JOIN commercialdocument_document d ON d.id = l.document_id
      WHERE v.product_id = ?1 AND l.item_type = 'product.variant' AND l.deleted_at IS NULL AND d.deleted_at IS NULL`,
  },
  {
    name: "kontrol planı",
    sql: "SELECT 1 FROM mfg_control_plan WHERE product_id = ?1 AND deleted_at IS NULL",
  },
  {
    name: "uygunsuzluk",
    sql: "SELECT 1 FROM mfg_nonconformity WHERE product_id = ?1 AND deleted_at IS NULL",
  },
] as const;

const OPENING = "mfg.opening";

/** `catalog`: the products in their four types. */
const catalogModule = (world: MfgWorld): OperationTable => {
  const { data, headOf, item, product, read, record, registry, stock } = world;
  const unitOf = (symbol: unknown) =>
    product.units.list().find((unit) => unit.symbol === symbol);
  const customOf = (card: ProductDetail | null): Record<string, unknown> =>
    card === null
      ? {}
      : (JSON.parse(card.customJson) as Record<string, unknown>);

  /** The other unit of a card: both of its fields, or neither. */
  const unitsOf = ({ value }: ProductRecordChange): ProductInput["units"] => {
    const symbol = value("second_unit") ?? null;
    const factor = value("second_factor") ?? null;
    if (symbol === null && factor === null) return [];
    if (symbol === null)
      return refuse("INVALID", "Miktarın hangi birimde olduğunu seçin.", {
        field: "second_unit",
      });
    if (factor === null)
      return refuse("INVALID", "Bir birimde kaç ana birim olduğunu yazın.", {
        field: "second_factor",
      });
    if (symbol === value("unit"))
      return refuse("INVALID", "İkinci birim ana birimle aynı olamaz.", {
        field: "second_unit",
      });
    return [
      {
        unitId: (unitOf(symbol) as NonNullable<ReturnType<typeof unitOf>>).id,
        factor: factor as Qty4,
      },
    ];
  };
  const withFields = (
    draft: ProductInput,
    change: ProductRecordChange
  ): ProductInput => {
    const { card, value } = change;
    const isTracked = value("lot_tracked") === true;
    return {
      ...draft,
      groupId: world.typeGroup(value("type") as ProductType) as GroupId,
      tracking: isTracked ? "lot" : "none",
      expiryKind: isTracked ? (value("expiry_kind") as ExpiryKind) : "none",
      issueRule: isTracked ? "fefo" : "fifo",
      units: unitsOf(change) as NonNullable<ProductInput["units"]>,
      custom: {
        // Left out of the text when the card names none.
        custom_json: JSON.stringify({
          ...customOf(card),
          warehouse: value("warehouse") ?? undefined,
        }),
        custom_search: "",
      },
    };
  };

  const openingOf = (id: string) => ({ type: OPENING, id });
  const saveStock = (id: string, { card, values }: ProductRecordChange) => {
    if (Object.hasOwn(values, "critical"))
      item.settings({
        product: id as ProductId,
        critical: (values.critical ?? null) as Qty4 | null,
      });
    const opening = values.opening_stock ?? null;
    if (opening === null) return;
    if (card !== null)
      refuse(
        "WRONG_STATUS",
        "Açılış stoğu yalnız yeni üründe yazılır; var olan ürünü Sayım'la düzeltin.",
        { field: "opening_stock" }
      );
    const head = headOf(id);
    if (head.isLotTracked)
      refuse(
        "INVALID",
        "Lotla izlenen ürünün stoğu Mal kabul'le girilir: her lotun numarası gerekir.",
        { field: "opening_stock" }
      );
    item.enter({
      product: id as ProductId,
      quantity: opening as Qty4,
      warehouse: world.homeOf(head),
      source: openingOf(id),
    });
  };

  const criticalOf = (variant: string): number | null =>
    read.one<{ critical: number | null }>(
      `SELECT min_qty AS critical FROM stock_item_policy
        WHERE variant_id = ? AND warehouse_id = ? AND deleted_at IS NULL`,
      variant,
      world.place("raw")
    )?.critical ?? null;
  /** The cards the engine's own filters leave; null when none of them is on. */
  const filtered = (
    filters: Readonly<Record<string, unknown>>
  ): readonly ProductId[] | null => {
    const types = (filters.type ?? []) as readonly string[];
    const ofType =
      types.length === 0
        ? null
        : read
            .all<{ id: ProductId }>(
              `SELECT p.id FROM product_product p JOIN product_group g ON g.id = p.group_id
                WHERE p.deleted_at IS NULL AND g.code IN (${marks(types)})`,
              ...types
            )
            .map(({ id }) => id);
    if (filters.critical !== true) return ofType;
    const low = item.belowCritical();
    if (ofType === null) return low;
    const kept = new Set(ofType);
    return low.filter((id) => kept.has(id));
  };

  const products = productRecord(data, product, {
    kinds: ["stock"],
    codePrefix: "U",
    priceIncludesVat: false,
    onHand: item.onHand,
    extra: {
      read: (card) => {
        const { type, variantId } = headOf(card.id);
        const critical = criticalOf(variantId);
        const isTracked = card.tracking === "lot";
        const [second] = card.units;
        return {
          type,
          second_unit:
            product.units.list().find(({ id }) => id === second?.unitId)
              ?.symbol ?? null,
          second_factor: second?.factor ?? null,
          lot_tracked: isTracked,
          expiry_kind: isTracked ? card.expiryKind : null,
          warehouse: customOf(card).warehouse ?? null,
          critical,
          opening_stock: null,
          standard_cost:
            read.one<{ total: number }>(
              "SELECT total FROM mfg_standard_cost WHERE product_id = ?",
              card.id
            )?.total ?? null,
          is_critical: critical !== null && stock.onHand(variantId) < critical,
        };
      },
      input: withFields,
      save: saveStock,
      undoInsert: (id) => {
        stock.reverse(openingOf(id));
      },
      filter: filtered,
    },
  }) as unknown as RecordService;

  registry.productListeners.push((event) => {
    if (event.type !== "product.product.removing") return;
    const used = PAPERS.find(
      ({ sql }) => read.one(`${sql} LIMIT 1`, event.productId) !== undefined
    );
    if (used !== undefined)
      event.refuse(
        `Ürün silinemez: ${used.name} içinde geçiyor. Etkin işaretini kaldırın.`
      );
  });
  registry.sources.push({
    module: "catalog",
    find: (search, limit) =>
      products
        .list({
          search,
          filters: {},
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map(({ code, id, name, type }) =>
          hit(
            "product",
            id,
            name as string,
            `${labelOf(PRODUCT_TYPE_OPTIONS, type as string)} · ${code as string}`
          )
        ),
  });
  return record(PRODUCT as never, products);
};

export { catalogModule };
