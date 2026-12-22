import type { ProductService } from "@handijitcom/domain-product/sqlite";
import type { WarehouseId } from "@handijitcom/domain-stock";
import type { StockService } from "@handijitcom/domain-stock/sqlite";
import {
  PRODUCT_TYPE_OPTIONS,
  SETTING,
  WAREHOUSE_ROLES,
} from "@handijitcom/engine-manufacturing-and-erp";
import type {
  ProductType,
  WarehouseRole,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { EngineWorld, SettingStore } from "@handijitcom/engine-kit/sqlite";

import type { Reader } from "./kit";

/** The program's own rows of two packages: the four warehouses it uses and the product types. */
type Places = {
  readonly place: (role: WarehouseRole) => WarehouseId;
  readonly typeGroup: (type: ProductType) => string;
};

/**
 * Makes what is missing when it is first asked for: a new file opens with all of them. A
 * warehouse is known by its id, so its user may call it anything.
 */
const createPlaces = ({
  product,
  read,
  settings,
  stock,
}: {
  readonly product: ProductService;
  readonly read: Reader;
  readonly settings: SettingStore;
  readonly stock: StockService;
}): Places => ({
  place: (role) => {
    const { value, version } = settings.entry(SETTING.warehouses);
    const known = value as Partial<Record<WarehouseRole, WarehouseId>>;
    const id = known[role];
    if (id !== undefined) return id;
    const made = stock.warehouses.save({ id: null, ...WAREHOUSE_ROLES[role] });
    settings.save(
      SETTING.warehouses,
      { ...known, [role]: made },
      version ?? undefined
    );
    return made;
  },
  typeGroup: (type) =>
    read.one<{ id: string }>(
      "SELECT id FROM product_group WHERE code = ? AND deleted_at IS NULL",
      type
    )?.id ??
    product.groups.save({
      id: null,
      parentId: null,
      code: type,
      name: (
        PRODUCT_TYPE_OPTIONS.find(
          ({ value }) => value === type
        ) as (typeof PRODUCT_TYPE_OPTIONS)[number]
      ).label,
    }),
});

/** Opens a new file with every warehouse and type; nobody's work, so "Geri al" never offers it. */
const installPlaces = ({
  context,
  place,
  typeGroup,
  undo,
}: Places & Pick<EngineWorld, "context" | "undo">): void => {
  context.transaction(() => {
    for (const { value } of PRODUCT_TYPE_OPTIONS) typeGroup(value);
    for (const role of Object.keys(WAREHOUSE_ROLES) as WarehouseRole[])
      place(role);
  });
  undo.clear();
};

export { createPlaces, installPlaces };
