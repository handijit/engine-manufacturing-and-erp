import { SETTING, WAREHOUSE } from "@handijitcom/engine-manufacturing-and-erp";
import type { WarehouseId } from "@handijitcom/domain-stock";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { refuse } from "../kit";
import type { MfgWorld } from "../world";

/** `stock`: the warehouses. */
const stockModule = ({ record, settings, stock }: MfgWorld): OperationTable => {
  const rowOf = (
    row: NonNullable<ReturnType<typeof stock.warehouses.get>>
  ) => ({
    id: row.id as string,
    version: row.version,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    code: row.code,
    name: row.name,
    item_count: row.itemCount,
    value: row.value,
  });
  const warehouses: RecordService = {
    list: ({ limit, offset, search, sort }) => {
      const wanted = search.toLocaleLowerCase("tr-TR");
      const rows = stock.warehouses
        .list()
        .filter(({ code, name }) =>
          `${code} ${name}`.toLocaleLowerCase("tr-TR").includes(wanted)
        )
        .map(rowOf)
        .sort((a, b) => a.name.localeCompare(b.name, "tr"));
      if (sort.direction === "desc") rows.reverse();
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const row = stock.warehouses.get(id as WarehouseId);
      return row === null || row.kind === "virtual" ? null : rowOf(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      return stock.warehouses.save({
        id: id as WarehouseId | null,
        ...(version === null ? {} : { version }),
        code: value("code") as string,
        name: value("name") as string,
      });
    },
    remove: ({ id }) => {
      const used = settings.read(SETTING.warehouses) as Record<string, string>;
      if (Object.values(used).includes(id))
        refuse(
          "WRONG_STATUS",
          "Program bu depoyu kullanıyor, silinemez. Adını değiştirebilirsiniz."
        );
      stock.warehouses.remove(id as WarehouseId);
    },
  };
  return record(WAREHOUSE as never, warehouses);
};

export { stockModule };
