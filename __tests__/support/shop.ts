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
  /** The whole refusal of a channel. */
  readonly refused: (channel: string, input?: unknown) => Refused;
};

/** A workshop to test in: 22 December 2026, Turkish noon. */
const openShop = (options: TestWorldOptions = {}): Shop => {
  let engine: MfgWorld | undefined;
  const world = createTestWorld({
    now: () => Date.parse("2026-12-22T09:00:00.000Z"),
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
    ...options,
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
    refused: (channel, input) => {
      const given = world.answer<{ ok: boolean } & Refused>(channel, input);
      if (given.ok) throw new Error(`${channel} was not refused`);
      return given;
    },
  };
};

export type { Row, Shop };
export { ONE, openShop };
