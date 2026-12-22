import { defineRecord } from "@handijitcom/engine-kit";

/** Depo (`stock.warehouse`): a tab of Stok. */
const WAREHOUSE = defineRecord({
  id: "warehouse",
  module: "stock",
  class: "main",
  channel: "stock.warehouse",
  terms: { one: "warehouse", many: "warehouse.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true, search: true },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 60,
    },
    item_count: { kind: "integer", label: "Stoklu ürün", readOnly: true },
    value: {
      kind: "number",
      label: "Stok değeri",
      scale: "kurus",
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "code", sortable: false },
      { field: "name" },
      { field: "item_count", sortable: false },
      { field: "value", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
});

export { WAREHOUSE };
