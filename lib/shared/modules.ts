/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built; nothing in the program switches one.
 */
const MODULE_LIST = [
  "core",
  "attachments",
  "party",
  "catalog",
  "bom",
  "stock",
  "orders",
  "workorders",
  "shopfloor",
  "purchasing",
  "trace",
  "costing",
  "outsourcing",
  "quality",
  "equipment",
  "staff",
  "dashboard",
  "transfer",
  "sample",
  "shell",
] as const;

type MfgModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  attachments: "core",
  party: "core",
  catalog: "core",
  bom: "catalog",
  stock: "catalog",
  orders: "stock",
  workorders: "bom",
  shopfloor: "workorders",
  purchasing: "stock",
  trace: "workorders",
  costing: "shopfloor",
  outsourcing: "workorders",
  quality: "staff",
  equipment: "shopfloor",
  staff: "core",
  dashboard: "core",
});

export type { MfgModule };
export { MODULE_LIST, MODULE_NEEDS };
