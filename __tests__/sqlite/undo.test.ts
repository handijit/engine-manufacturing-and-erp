// "Geri al" beside a done message keeps its word: every operation a screen offers it for is done
// here on the workshop's sample and taken back, and the whole file is as it was. A new offer
// without a case fails the last test.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { WORKSHOP_SAMPLE } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { TODAY } from "../support/workshop";

const DUE = "2027-02-01";

/**
 * Every row that stands in the file, without what each write moves on and what only the program
 * reads; a number given stays given.
 */
const fileOf = ({ read }: Shop): Record<string, unknown[]> =>
  Object.fromEntries(
    read<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'
        AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%'
        AND name NOT LIKE '%journal%' AND name NOT LIKE '%undo%'
        AND name NOT IN ('data_sequence', 'commercialdocument_search_row')`
    ).map(({ name }) => [
      name,
      read<Record<string, unknown>>(`SELECT * FROM "${name}"`)
        .filter((row) => (row["deleted_at"] ?? null) === null)
        .map((row) => JSON.stringify({ ...row, updated_at: 0, version: 0 }))
        .sort(),
    ])
  );
const changed = (
  was: Record<string, unknown[]>,
  is: Record<string, unknown[]>
): string[] =>
  Object.keys(is).filter(
    (name) => JSON.stringify(was[name]) !== JSON.stringify(is[name])
  );

/** The first record of a list, or the first `fits` takes. */
const one = (
  shop: Shop,
  channel: string,
  fits: (row: Row) => boolean = () => true
): Row => shop.rows(channel, { limit: 200 }).find(fits) as Row;
const fresh = ({ id, version }: Row): object => ({ id, version });
const removal =
  (channel: string, values: (shop: Shop) => object) =>
  (shop: Shop): [string, object] => [
    `${channel}:remove`,
    fresh(shop.save(channel, values(shop))),
  ];
const product = (shop: Shop, name: string): string =>
  one(shop, "catalog.product", (row) => row["name"] === name).id;
const firm = (shop: Shop, kind: string): string =>
  one(shop, "party.contact", (row) => row["kind"] === kind).id;
const openBox = (shop: Shop): { box: Row; line: string } => {
  const box = shop.save("trace.package", { kind: "box" });
  shop.call("trace.package.scanIn", {
    package: box.id,
    product: product(shop, "Meşe sandalye"),
    lot: one(shop, "stock.lot", (row) => row["lot_no"] === "L-0021").id,
    quantity: ONE,
  });
  const [line] = shop.read<{ id: string }>(
    "SELECT id FROM mfg_package_line WHERE package_id = ? AND deleted_at IS NULL",
    box.id
  );
  return { box, line: line?.id as string };
};
const draftRecipe = (shop: Shop): Row => {
  const active = one(shop, "bom.bom", (row) => row["state"] === "current");
  const { id } = shop.call<Row>("bom.bom.newRevision", { id: active.id });
  return shop.get("bom.bom", id);
};
const openAction = (shop: Shop): string =>
  one(shop, "quality.action", (row) => row["status"] === "open").id;
const complete = (action: string): object => ({
  action,
  cause: "Kalınlık ölçülmüyordu",
  work: "Ölçüm eklendi",
  doneOn: TODAY,
});

/** The VAT of a draft order's lines, changed at its end. */
const vatOf =
  (channel: "orders.order" | "purchasing.order", side: string, goods: string) =>
  (shop: Shop): [string, object] => {
    const { id } = shop.save(channel, {
      contact: firm(shop, side),
      date: TODAY,
      ...(side === "customer" ? { due_on: DUE } : {}),
      lines: [
        { product: product(shop, goods), quantity: ONE, unit_price: ONE },
      ],
    });
    const { draft } = shop.call<{
      draft: { lines: readonly { id: string }[] };
    }>(`${channel}.totals`, { order: id });
    return [
      `${channel}.vat`,
      {
        order: id,
        lines: draft.lines.map(({ id: line }) => ({
          line,
          vatRate: 100,
          exemptionCode: null,
          withholding: null,
        })),
        vatCorrections: [],
      },
    ];
  };

/** The discount of the whole of a draft order. */
const discountOf =
  (channel: "orders.order" | "purchasing.order", side: string, goods: string) =>
  (shop: Shop): [string, object] => [
    `${channel}.discount`,
    {
      order: (vatOf(channel, side, goods)(shop)[1] as { order: string }).order,
      discount: { rate: 1_000 },
    },
  ];

/** What the case prepares, then the write a screen makes. */
type Prepare = (shop: Shop) => [string, object];
const CASES: Readonly<Record<string, Prepare>> = {
  "party.contact:remove": removal("party.contact", () => ({
    name: "Yeni firma",
    kind: "customer",
  })),
  "staff.employee:remove": removal("staff.employee", () => ({ name: "Can" })),
  "equipment.equipment:remove": removal("equipment.equipment", (shop) => ({
    name: "Zımpara",
    kind: "machine",
    workcenter: one(shop, "bom.workcenter").id,
    plans: [{ name: "Yağlama", interval: 1, interval_unit: "month" }],
  })),
  "catalog.product:remove": removal("catalog.product", () => ({
    name: "Vida",
    type: "raw",
    unit: "adet",
    expiry_kind: "none",
  })),
  "trace.package:remove": removal("trace.package", () => ({ kind: "box" })),
  "quality.nonconformity:remove": removal("quality.nonconformity", (shop) => ({
    origin: "production",
    product: product(shop, "Meşe sandalye"),
    quantity: ONE,
    description: "Çizik",
  })),
  "quality.action:remove": removal("quality.action", (shop) => ({
    owner: one(shop, "staff.employee").id,
    subject: "Ölçüm",
    due_on: DUE,
  })),
  "workorders.order:remove": removal("workorders.order", (shop) => ({
    product: product(shop, "Meşe sandalye"),
    planned_qty: ONE,
  })),
  "orders.order:remove": removal("orders.order", (shop) => ({
    contact: firm(shop, "customer"),
    date: TODAY,
    due_on: DUE,
    lines: [
      {
        product: product(shop, "Meşe sandalye"),
        quantity: ONE,
        unit_price: ONE,
      },
    ],
  })),
  "purchasing.order:remove": removal("purchasing.order", (shop) => ({
    contact: firm(shop, "supplier"),
    date: TODAY,
    lines: [
      { product: product(shop, "MDF 18 mm"), quantity: ONE, unit_price: ONE },
    ],
  })),
  "bom.bom:remove": (shop) => ["bom.bom:remove", fresh(draftRecipe(shop))],
  "bom.bom.activate": (shop) => ["bom.bom.activate", fresh(draftRecipe(shop))],
  "bom.bom.newRevision": (shop) => [
    "bom.bom.newRevision",
    { id: one(shop, "bom.bom", (row) => row["state"] === "current").id },
  ],
  "bom.bom.correct": (shop) => {
    const { id } = one(shop, "bom.bom", (row) => row["state"] === "current");
    return [
      "bom.bom.correct",
      {
        id,
        output_quantity: ONE,
        components: [{ product: product(shop, "MDF 18 mm"), quantity: ONE }],
      },
    ];
  },
  "orders.order.vat": vatOf("orders.order", "customer", "Meşe sandalye"),
  "purchasing.order.vat": vatOf("purchasing.order", "supplier", "MDF 18 mm"),
  "orders.order.discount": discountOf(
    "orders.order",
    "customer",
    "Meşe sandalye"
  ),
  "purchasing.order.discount": discountOf(
    "purchasing.order",
    "supplier",
    "MDF 18 mm"
  ),
  "orders.order.setDueDate": (shop) => [
    "orders.order.setDueDate",
    {
      order: one(shop, "orders.order", (row) => row["status"] === "open").id,
      dueOn: DUE,
    },
  ],
  "purchasing.order.setDueDate": (shop) => [
    "purchasing.order.setDueDate",
    {
      order: one(shop, "purchasing.order", (row) => row["status"] === "waiting")
        .id,
      dueOn: DUE,
    },
  ],
  "purchasing.createOrders": (shop) => [
    "purchasing.createOrders",
    {
      lines: [
        {
          product: product(shop, "MDF 18 mm"),
          quantity: ONE,
          supplier: firm(shop, "supplier"),
        },
      ],
    },
  ],
  "orders.shipment.setDispatchNo": (shop) => [
    "orders.shipment.setDispatchNo",
    { shipment: one(shop, "orders.shipment").id, dispatchNo: "IRS-9" },
  ],
  "stock.return.setDispatchNo": (shop) => [
    "stock.return.setDispatchNo",
    { id: one(shop, "stock.return").id, dispatchNo: "IRS-9" },
  ],
  "outsourcing.setDispatchNo": (shop) => [
    "outsourcing.setDispatchNo",
    { job: one(shop, "outsourcing.job").id, dispatchNo: "IRS-9" },
  ],
  "trace.package.scanIn": (shop) => {
    const { box } = openBox(shop);
    return [
      "trace.package.scanIn",
      {
        package: box.id,
        product: product(shop, "Meşe sandalye"),
        lot: one(shop, "stock.lot", (row) => row["lot_no"] === "L-0021").id,
        quantity: ONE,
      },
    ];
  },
  "trace.package.removeLine": (shop) => [
    "trace.package.removeLine",
    { line: openBox(shop).line },
  ],
  "trace.package.setQuantity": (shop) => [
    "trace.package.setQuantity",
    { line: openBox(shop).line, quantity: 2 * ONE },
  ],
  "trace.package.close": (shop) => [
    "trace.package.close",
    { package: openBox(shop).box.id },
  ],
  "trace.package.reopen": (shop) => [
    "trace.package.reopen",
    {
      package: one(shop, "trace.package", (row) => row["status"] === "closed")
        .id,
    },
  ],
  "trace.recall.close": (shop) => {
    const recall = shop.call<Row>("trace.recall.open", {
      lot: one(shop, "stock.lot", (row) => row["lot_no"] === "L-0032").id,
      reason: "Tutkal açılıyor",
    });
    return [
      "trace.recall.close",
      { recall: recall.id, resolution: "Toplandı" },
    ];
  },
  "equipment.breakdown.fix": (shop) => [
    "equipment.breakdown.fix",
    {
      breakdown: one(
        shop,
        "equipment.breakdown",
        (row) => row["is_open"] === true
      ).id,
      work: "Sigorta değişti",
    },
  ],
  "equipment.move": (shop) => [
    "equipment.move",
    {
      equipment: one(
        shop,
        "equipment.equipment",
        (row) => row["kind"] === "mould" && row["workcenter"] !== null
      ).id,
      workcenter: null,
    },
  ],
  "workorders.queue.reorder": (shop) => {
    const [first] = shop.read<{ workcenter: string }>(
      `SELECT workcenter_id AS workcenter FROM mfg_wo_operation
        WHERE status IN ('ready', 'waiting') AND workcenter_id IS NOT NULL
        GROUP BY workcenter_id ORDER BY count(*) DESC LIMIT 1`
    );
    const queue = shop.read<{ id: string }>(
      `SELECT id FROM mfg_wo_operation WHERE workcenter_id = ?
        AND status IN ('ready', 'waiting') ORDER BY queue_order DESC, id DESC`,
      first?.workcenter as string
    );
    return [
      "workorders.queue.reorder",
      { ...first, operations: queue.map(({ id }) => id) },
    ];
  },
  "workorders.createMissing": (shop) => {
    const order = shop.save("workorders.order", {
      product: product(shop, "Meşe sandalye"),
      planned_qty: 500 * ONE,
    });
    return ["workorders.createMissing", { order: order.id }];
  },
  "quality.inspection.start": (shop) => {
    const plan = one(shop, "quality.plan");
    return [
      "quality.inspection.start",
      {
        plan: plan.id,
        lot: one(
          shop,
          "stock.lot",
          (row) =>
            row["product"] === plan["product"] && row["state"] === "released"
        ).id,
      },
    ];
  },
  "quality.action.complete": (shop) => [
    "quality.action.complete",
    complete(openAction(shop)),
  ],
  "quality.action.check": (shop) => {
    const action = openAction(shop);
    shop.call("quality.action.complete", complete(action));
    return [
      "quality.action.check",
      { action, isEffective: true, note: "Tekrarlamadı", checkedOn: TODAY },
    ];
  },
};

/** A few at a time: each reads the whole file twice. */
const SOME = 8;
const GROUP_TIMEOUT_MS = 120_000;
const NAMES = Object.keys(CASES);
const GROUPS = Array.from({ length: Math.ceil(NAMES.length / SOME) }, (_, at) =>
  NAMES.slice(at * SOME, (at + 1) * SOME)
);

it.each(GROUPS)(
  "takes back the whole of %s and those after it",
  (...names) => {
    const shop = openShop({
      sector: { sample: WORKSHOP_SAMPLE },
      now: () => Date.parse(`${TODAY}T12:00:00+03:00`),
    });
    shop.call("sample.load");
    const outcome = Object.fromEntries(
      names.map((name) => {
        try {
          const [channel, input] = (CASES[name] as Prepare)(shop);
          const was = fileOf(shop);
          const before = shop.engine.undo.peek()?.to;
          shop.call(channel, input);
          const wrote = shop.engine.undo.peek()?.to !== before;
          shop.engine.undo.undo();
          const left = changed(was, fileOf(shop));
          return [name, wrote ? left : "wrote nothing"];
        } catch (error) {
          return [name, String(error)];
        }
      })
    );
    expect(outcome).toEqual(
      Object.fromEntries(names.map((name) => [name, []]))
    );
  },
  GROUP_TIMEOUT_MS
);

it("is tried above for every operation a screen offers it for", () => {
  const folder = resolve(import.meta.dirname, "../../lib/react");
  const offered = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) => {
      const text = readFileSync(resolve(folder, file), "utf8");
      return [
        ...text
          .split(/canUndo: true|undoneTo: \{/)
          .slice(0, -1)
          .map(
            (part) =>
              [...part.matchAll(/\bchannel(?:: "([\w.:-]+)"|,)/g)].at(-1)?.[1]
          ),
        ...[...text.matchAll(/\bwrite\(\s*"([\w.]+)"[^;]*?\bonUndone:/g)].map(
          ([, channel]) => channel
        ),
        // The end of both orders is one part.
        ...(/`\$\{channel\}\.vat`[^;]*?\bonUndone:/.test(text)
          ? ["orders.order.vat", "purchasing.order.vat"]
          : []),
        ...(/`\$\{channel\}\.discount`[^;]*?\bonUndone:/.test(text)
          ? ["orders.order.discount", "purchasing.order.discount"]
          : []),
        // One dialog writes the number of three papers.
        ...[...text.matchAll(/"([\w.]+\.setDispatchNo)"/g)].map(
          ([, channel]) => channel
        ),
      ];
    })
    .filter((channel) => channel !== undefined);
  expect([...new Set(offered)].sort()).toEqual([...NAMES].sort());
});
