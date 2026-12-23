import { createTestWorld } from "@handijitcom/engine-manufacturing-and-erp/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-manufacturing-and-erp/testing";
import type { MfgWorld } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { onTestFinished } from "vitest";

/** 1 in `Qty4` and one lira in `Price4`. */
const ONE = 10_000;

type Row = Record<string, unknown> & {
  readonly id: string;
  readonly version: number;
};

type Refused = {
  readonly code: string;
  readonly message: string;
  readonly fields: readonly { readonly field: string }[];
  readonly details?: Readonly<Record<string, unknown>>;
};

type Shop = TestWorld & {
  /** The open file's own services. */
  readonly engine: MfgWorld;
  readonly save: (channel: string, values: object, row?: Row) => Row;
  readonly get: (channel: string, id: string) => Row;
  readonly rows: (channel: string, query?: object) => Row[];
  /** A raw material unless told otherwise. */
  readonly product: (values?: object) => Row;
  readonly station: (values?: object) => Row;
  /** A recipe put in force today. */
  readonly recipe: (values: object) => Row;
  /** A firm: a customer unless told otherwise. */
  readonly firm: (name: string, kind?: string) => Row;
  /** Goods in the product's own warehouse at a unit price (in lira), as a lot when it names one. */
  readonly stockIn: (
    product: Row,
    quantity: number,
    options?: { lot?: string; expiresOn?: string; price?: number }
  ) => string | null;
  readonly onHand: (product: Row) => number;
  /** The whole refusal of a channel. */
  readonly refused: (channel: string, input?: unknown) => Refused;
};

/** The minutes past nine, on the day of the tests, as an event's time. */
const minute = (past: number): string =>
  new Date(
    Date.parse("2026-12-22T05:00:00.000Z") + past * 60_000
  ).toISOString();

/** A table of a lot-tracked top and screws, cut and then put together. */
const tableShop = (options?: TestWorldOptions) => {
  const shop = openShop(options);
  const top = shop.product({
    name: "Tabla",
    lot_tracked: true,
    expiry_kind: "none",
  });
  const screw = shop.product({ name: "Vida" });
  const table = shop.product({
    name: "Masa",
    type: "finished",
    lot_tracked: true,
    expiry_kind: "none",
  });
  const cut = shop.station({ name: "Kesim", hourly_rate: 60_000 });
  const mount = shop.station({ name: "Montaj", hourly_rate: 30_000 });
  const recipe = shop.recipe({
    product: table.id,
    components: [
      { product: top.id, quantity: ONE, operation: 1 },
      { product: screw.id, quantity: 4 * ONE, operation: 2 },
    ],
    operations: [
      { name: "Kesim", workcenter: cut.id, unit_seconds: 60 },
      { name: "Montaj", workcenter: mount.id, unit_seconds: 120 },
    ],
  });
  const reason = (kind: "scrap" | "downtime", name: string) =>
    shop.save("shopfloor.reason", { kind, name });
  const order = (quantity: number, values: object = {}) =>
    shop.save("workorders.order", {
      product: table.id,
      planned_qty: quantity * ONE,
      ...values,
    });
  const detail = (id: string) =>
    shop.call<OrderDetail>("workorders.detail", { order: id });
  /** Writes an event of an order's operation, by its place. */
  const event = (
    id: string,
    seq: number,
    name: string,
    values: { quantity?: number } & Record<string, unknown> = {}
  ): string =>
    shop.call<{ id: string }>("shopfloor.event", {
      operation: (detail(id).operations[seq - 1] as { id: string }).id,
      event: name,
      ...values,
      ...(values.quantity === undefined
        ? {}
        : { quantity: values.quantity * ONE }),
    }).id;
  return {
    shop,
    top,
    screw,
    table,
    cut,
    mount,
    recipe,
    reason,
    order,
    detail,
    event,
  };
};

type OrderDetail = {
  readonly materials: readonly {
    readonly material: string;
    readonly name: string;
    readonly required: number;
    readonly issued: number;
    readonly free: number;
    readonly missing: number;
  }[];
  readonly operations: readonly {
    readonly id: string;
    readonly name: string;
    readonly status: string;
    readonly good: number;
    readonly scrap: number;
    readonly runMinutes: number;
    readonly handed: number;
  }[];
  readonly postings: readonly {
    readonly id: string;
    readonly kind: string;
    readonly isReversed: boolean;
    readonly lines: readonly { readonly lotNo: string | null }[];
  }[];
  readonly received: number;
  readonly history: readonly {
    readonly status: string;
    readonly reason: string;
  }[];
  readonly cost: null | {
    readonly good: number;
    readonly unit: number;
    readonly actual: Readonly<Record<string, number>>;
    readonly standard: Readonly<Record<string, number>>;
    readonly difference: Readonly<Record<string, number>>;
  };
};

/** A workshop to test in: 22 December 2026, Turkish noon. */
const openShop = ({ sector, ...options }: TestWorldOptions = {}): Shop => {
  let engine: MfgWorld | undefined;
  const world = createTestWorld({
    now: () => Date.parse("2026-12-22T09:00:00.000Z"),
    ...options,
    sector: {
      ...sector,
      operations: (opened) => {
        engine = opened;
        return sector?.operations?.(opened) ?? {};
      },
    },
  });
  onTestFinished(world.close);
  let made = 0;
  const save: Shop["save"] = (channel, values, row) =>
    world.call<Row>(`${channel}:save`, {
      ...(row === undefined ? {} : { id: row.id, version: row.version }),
      ...values,
    });
  return {
    ...world,
    engine: engine as MfgWorld,
    save,
    get: (channel, id) => world.call<Row>(`${channel}:get`, id),
    rows: (channel, query = {}) =>
      world.call<{ rows: Row[] }>(`${channel}:list`, query).rows,
    product: (values = {}) =>
      save("catalog.product", {
        name: `Malzeme ${String(++made)}`,
        type: "raw",
        ...values,
      }),
    station: (values = {}) =>
      save("bom.workcenter", { name: `İstasyon ${String(++made)}`, ...values }),
    recipe: (values) => {
      const { id, version } = save("bom.bom", {
        valid_from: "2026-12-22",
        ...values,
      });
      world.call("bom.bom.activate", { id, version });
      return world.call<Row>("bom.bom:get", id);
    },
    firm: (name, kind = "customer") => save("party.contact", { name, kind }),
    stockIn: ({ id }, quantity, { expiresOn, lot, price = 10 } = {}) => {
      const { headOf, homeOf, stock } = engine as MfgWorld;
      const head = headOf(id);
      stock.goods.receive({
        source: { type: "test.receipt", id: `receipt-${String(++made)}` },
        lines: [
          {
            variantId: head.variantId,
            warehouseId: homeOf(head),
            quantity: (quantity * ONE) as never,
            unitCost: (price * ONE) as never,
            ...(lot === undefined ? {} : { lot }),
            ...(expiresOn === undefined ? {} : { expiresOn }),
          },
        ],
      });
      return lot === undefined
        ? null
        : (stock.lots.find(id as never, lot) as { id: string }).id;
    },
    onHand: ({ id }) => {
      const { headOf, stock } = engine as MfgWorld;
      return stock.onHand(headOf(id).variantId) / ONE;
    },
    refused: (channel, input) => {
      const given = world.answer<{ ok: boolean } & Refused>(channel, input);
      if (given.ok) throw new Error(`${channel} was not refused`);
      return given;
    },
  };
};

export type { OrderDetail, Row, Shop };
export { minute, ONE, openShop, tableShop };
