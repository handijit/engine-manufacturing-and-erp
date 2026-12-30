// S13: how fast a workshop with 20.000 orders, half a million events and 100.000 lots drawn
// answers. It takes minutes and gigabytes, so it runs only when asked for:
// `SCALE=20000 npx vitest run __tests__/scale.test.ts --silent=false --coverage.enabled=false`.
import { loadavg } from "node:os";

import { operationCode } from "@handijitcom/engine-manufacturing-and-erp";
import { initialValues } from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { minute, ONE, openShop } from "./support/shop";
import type { OrderDetail, Row } from "./support/shop";
import { multiply } from "./support/volume";

const ORDERS = Number(process.env["SCALE"] ?? 0);
/** Measures some of the answers only, by a part of their names (`SCALE_ONLY=report`). */
const ONLY = process.env["SCALE_ONLY"] ?? "";
const TODAY = "2026-12-22";
/** The day a part of it is taken back and written again. */
const LATER = "2026-12-24";
/** Orders of one job, each making what the next is made of; and the operations of each. */
const LEVELS = 4;
const OPERATIONS = 5;
const RAWS = 5;
/** Of the customers' orders, one in so many is still open: its part at a firm, its fault not put right. */
const STILL_OPEN = 10;

describe.skipIf(ORDERS === 0)("a workshop with years behind it", () => {
  it("answers in time (S13)", { timeout: 60 * 60_000 }, () => {
    let day = TODAY;
    const shop = openShop({ now: () => Date.parse(`${day}T09:00:00.000Z`) });
    const stations = Array.from({ length: OPERATIONS }, () => shop.station());
    const tracked = { lot_tracked: true, expiry_kind: "none" };
    const raws = Array.from({ length: RAWS }, () => shop.product(tracked));
    const goods = Array.from({ length: LEVELS }, (_, level) =>
      shop.product({
        ...tracked,
        name: `Mamul ${String(level + 1)}`,
        type: level === LEVELS - 1 ? "finished" : "semi",
      })
    );
    const last = goods[LEVELS - 1] as Row;
    for (const [level, { id }] of goods.entries())
      shop.recipe({
        product: id,
        components: [
          ...(level === 0 ? raws : [goods[level - 1] as Row, ...raws.slice(1)]),
        ].map((from) => ({ product: from.id, quantity: ONE, operation: 1 })),
        operations: stations.map(({ id: workcenter }, at) => ({
          name: `Operasyon ${String(at + 1)}`,
          workcenter,
          unit_seconds: 30,
        })),
      });
    const customer = shop.firm("Yıldız Mobilya");
    const staff = shop.save("staff.employee", { name: "Ali Usta" });
    const flaw = shop.save("shopfloor.reason", {
      kind: "scrap",
      name: "Çizik",
    });
    const detail = (order: string): OrderDetail =>
      shop.call<OrderDetail>("workorders.detail", { order });
    /** The order's entry, its last goods and its end are taken back and written again. */
    const again = (order: string): string => {
      const { operations, postings } = detail(order);
      const reason = "Yanlış";
      shop.call("workorders.posting.reverse", {
        posting: postings.find(({ kind }) => kind === "output")?.id,
        reason,
      });
      const operation = (operations.at(-1) as { id: string }).id;
      const written = shop.engine.read.all<{ id: string; event: string }>(
        "SELECT id, event FROM mfg_operation_log WHERE operation_id = ? ORDER BY at DESC, id DESC LIMIT 2",
        operation
      );
      for (const { id } of written)
        shop.call("shopfloor.event.reverse", { event: id, reason });
      for (const { event } of written.toReversed())
        shop.call("shopfloor.event", {
          operation,
          event,
          employee: staff.id,
          ...(event === "good" ? { quantity: 3 * ONE } : {}),
        });
      const { lot } = shop.call<{ lot: string }>("workorders.receiveOutput", {
        order,
        quantity: 9 * ONE,
      });
      shop.call("workorders.close", { order });
      return lot;
    };
    let made = 0;
    /** One job: raw lots in, an order for each level, its events, what it made sent. */
    const job = (): void => {
      made += 1;
      const lots = new Map<string, string>(
        raws.map((raw, at) => [
          raw["name"] as string,
          shop.stockIn(raw, 100, {
            lot: `H${String(made)}-${String(at)}`,
          }) as string,
        ])
      );
      for (const good of goods) {
        const { id } = shop.save("workorders.order", {
          product: good.id,
          planned_qty: 10 * ONE,
          due_on: TODAY,
        });
        // One of the level below was spoiled: nine go on.
        shop.call("workorders.release", { order: id, reason: "Bir eksik" });
        shop.call("workorders.issue", {
          order: id,
          lines: detail(id).materials.map(({ material, name }) => ({
            material,
            lot: lots.get(name),
            quantity: 9 * ONE,
          })),
        });
        for (const [at, { id: operation }] of detail(id).operations.entries())
          for (const [turn, [event, quantity]] of (
            [
              ["start", null],
              ["good", 3],
              // Only the first station spoils one: the rest pass on what they were handed.
              [at === 0 ? "scrap" : "good", at === 0 ? 1 : 3],
              ["good", at === 0 ? 6 : 3],
              ["finish", null],
            ] as const
          ).entries())
            shop.call("shopfloor.event", {
              operation,
              event,
              employee: staff.id,
              at: minute(-170 + at * 30 + turn * 5),
              ...(quantity === null ? {} : { quantity: quantity * ONE }),
              ...(event === "scrap" ? { reason: flaw.id } : {}),
            });
        const output = shop.call<{ lot: string }>("workorders.receiveOutput", {
          order: id,
          quantity: 9 * ONE,
        });
        lots.set(good["name"] as string, output.lot);
        shop.call("workorders.close", { order: id });
        // The engine's clock never goes back: only the job that is copied goes on on a later day.
        if (good.id === last.id && made > 1) day = LATER;
        if (good.id === last.id) lots.set(good["name"] as string, again(id));
      }
      shop.call("orders.shipment.post", {
        contact: customer.id,
        date: day,
        lines: [
          {
            product: last.id,
            lot: lots.get(last["name"] as string),
            quantity: 5 * ONE,
          },
        ],
      });
    };
    const wood = shop.product();
    const part = shop.product({ name: "Boyalı ayak", type: "finished" });
    shop.recipe({
      product: part.id,
      components: [{ product: wood.id, quantity: ONE, operation: 1 }],
      operations: [
        { name: "Boya", workcenter: stations[0]?.id, unit_seconds: 30 },
      ],
    });
    const painter = shop.firm("Boya Ltd.", "subcontractor");
    /** A customer's order whose part is worked at a firm, and a fault of it to put right. */
    const sale = (isOpen: boolean) => (): void => {
      shop.stockIn(wood, 10);
      const order = shop.save("orders.order", {
        contact: customer.id,
        date: "2026-12-01",
        due_on: "2026-12-20",
        lines: [{ product: part.id, quantity: 10 * ONE }],
      });
      const [work] = shop.call<{ orders: { id: string }[] }>(
        "orders.order.createWorkOrders",
        { order: order.id }
      ).orders as [{ id: string }];
      shop.call("workorders.release", { order: work.id, reason: "Hacim" });
      shop.call("workorders.issue", {
        order: work.id,
        lines: detail(work.id).materials.map(({ material }) => ({
          material,
          quantity: 10 * ONE,
        })),
      });
      const sent = shop.call<Row>("outsourcing.send", {
        operation: detail(work.id).operations[0]?.id,
        contact: painter.id,
        quantity: 10 * ONE,
        sentOn: "2026-12-10",
        expectedOn: "2026-12-18",
      });
      shop.call("outsourcing.return", {
        job: sent.id,
        good: (isOpen ? 4 : 10) * ONE,
        scrap: 0,
        on: TODAY,
      });
      const fault = shop.save("quality.nonconformity", {
        origin: "customer",
        product: part.id,
        quantity: ONE,
        description: "Boya aktı",
      });
      const action = shop.save("quality.action", {
        subject: "Boya akıyor",
        nonconformity: fault.id,
        owner: staff.id,
        due_on: "2026-12-20",
      });
      if (isOpen) return;
      shop.call("quality.action.complete", {
        action: action.id,
        cause: "Boya ince",
        work: "Karışım değişti",
        doneOn: TODAY,
      });
      shop.call("workorders.receiveOutput", {
        order: work.id,
        quantity: 10 * ONE,
      });
      shop.call("orders.shipment.post", {
        contact: customer.id,
        order: order.id,
        date: TODAY,
        lines: [{ product: part.id, quantity: 10 * ONE }],
      });
    };
    const sales = ORDERS / LEVELS;
    /** What the reports of these have to look through. */
    const LEAST: Readonly<Record<string, number>> = {
      "orders.progress": sales / STILL_OPEN,
      "quality.actions": sales,
      "outsourcing.jobs": sales,
      // Each order's cost, and each closing of the last one's that was taken back: on and off.
      "costing.orders": ORDERS + (2 * ORDERS) / LEVELS,
    };
    // Before the jobs: the whole file is read each time.
    for (const [isOpen, count] of [
      [true, sales / STILL_OPEN],
      [false, sales],
    ] as const) {
      sale(isOpen)();
      multiply(shop.directory, count, sale(isOpen));
    }
    // The first one opens the rows every job only adds to.
    job();
    const rows = multiply(shop.directory, ORDERS / LEVELS, job);
    expect(
      shop.call<{ total: number }>("workorders.order:list", {}).total
    ).toBe(ORDERS + 2 * LEVELS + sales + sales / STILL_OPEN + 4);
    // Each job's last closing was taken back on a later day.
    expect(
      shop.engine.read.one<{ count: number }>(
        "SELECT COUNT(*) AS count FROM mfg_reopening"
      )?.count
    ).toBeGreaterThan(ORDERS / LEVELS);
    const waiting = shop.save("workorders.order", {
      product: last.id,
      planned_qty: 1_000 * ONE,
    });
    shop.call("workorders.release", { order: waiting.id, reason: "Hacim" });
    const code = operationCode(
      shop.get("workorders.order", waiting.id)["code"] as string,
      1
    );

    const taken: Record<string, string> = {};
    const over: string[] = [];
    const tenths = (ms: number): number => Math.round(ms * 10) / 10;
    /**
     * The middle one of ten answers, in ms on the clock, as the person waits for it. What the
     * processor itself worked is said beside it: the rest is what the computer did meanwhile.
     */
    const time = (
      name: string,
      limit: number,
      ask: (turn: number) => unknown
    ): void => {
      if (!name.includes(ONLY)) {
        ask(0);
        return;
      }
      const times = Array.from({ length: 10 }, (_, turn) => {
        const worked = process.threadCpuUsage();
        const start = performance.now();
        ask(turn);
        const waited = performance.now() - start;
        const { system, user } = process.threadCpuUsage(worked);
        return { waited, worked: (system + user) / 1_000 };
      });
      const { waited, worked } = times.toSorted(
        (a, b) => a.waited - b.waited
      )[5] as (typeof times)[number];
      taken[name] =
        `${String(tenths(waited))} ms, işlemci ${String(tenths(worked))}`;
      if (waited > limit)
        over.push(
          `${name}: ${taken[name]}, hedef ${String(limit)}, yük ${(loadavg()[0] ?? 0).toFixed(1)}`
        );
    };
    let state: unknown;
    const card = (read: string): void => {
      ({ state } = shop.call<{ state: unknown }>("shopfloor.scan", {
        code: read,
        ...(state === undefined ? {} : { state }),
      }));
    };
    time("a card that asks", 100, () => card(code));
    card("CMD-BASLAT");
    time("the cards of good goods", 100, () => {
      for (const read of ["CMD-SAGLAM", "NUM-5", "NUM-ONAY"]) card(read);
    });
    time("a code read", 100, (turn) =>
      shop.call("shell.scan.route", { code: `UE-0009X${String(turn * 37)}` })
    );
    const some = shop.rows("stock.lot", {
      filters: { product: [last.id] },
      limit: 10,
    });
    const raw = shop.rows("stock.lot", {
      filters: { product: [(raws[1] as Row).id] },
      limit: 10,
    });
    // Every copy has a tree of its own: four levels made, and what they were made of.
    expect(
      shop.call<{ nodes: unknown[] }>("trace.genealogy", {
        lot: (some[9] as Row).id,
        direction: "back",
      }).nodes.length
    ).toBeGreaterThan(LEVELS * (RAWS - 1));
    time("a family tree back", 500, (turn) =>
      shop.call("trace.genealogy", {
        lot: (some[turn] as Row).id,
        direction: "back",
      })
    );
    time("a family tree forward", 500, (turn) =>
      shop.call("trace.genealogy", {
        lot: (raw[turn] as Row).id,
        direction: "forward",
      })
    );
    time("Bugün", 1_000, () => shop.call("dashboard.today"));
    time("search box", 150, (turn) =>
      shop.call("shell.search", { text: `ue-0009x${String(turn)}` })
    );
    for (const list of [
      "workorders.order",
      "stock.lot",
      "catalog.product",
      "orders.shipment",
      "bom.workcenter",
    ]) {
      time(`list ${list}`, 1_000, () => shop.rows(list));
      time(`list ${list}, searched`, 1_000, (turn) =>
        shop.rows(list, { search: `X${String(turn)}` })
      );
    }
    time("an order's page", 300, () => detail(waiting.id));
    time("a queue", 1_000, () => shop.call("workorders.queue", {}));
    time("the needs", 1_000, () => shop.call("purchasing.needs", {}));
    const reports = shop
      .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
      .flatMap((group) => group.reports);
    for (const { id } of reports) {
      const { definition } = shop.call<{ definition: ReportDefinition }>(
        "dashboard.report.get",
        { id }
      );
      const filters = initialValues(definition, LATER);
      const least = LEAST[id];
      if (least !== undefined)
        expect(
          shop.call<{ total: number }>("dashboard.report.page", {
            id,
            request: { filters, limit: 50, grouping: null },
          }).total
        ).toBeGreaterThan(least);
      const ask = (words: string, more: object, limit = 1_000): void =>
        time(`report ${definition.title}${words}`, limit, () =>
          shop.call("dashboard.report.page", {
            id,
            request: {
              filters: { ...filters, ...more },
              limit: 50,
              grouping: null,
            },
          })
        );
      ask("", {});
      // Through each of its filters by itself, over a year: a page is read by the index of
      // its order, so the few rows a filter keeps may cost all of them.
      const known = definition.filters ?? [];
      const wide = Object.fromEntries(
        known
          .filter(({ type }) => type === "dateRange")
          .map(({ key }) => [key, { from: "2025-12-25", to: LATER }])
      );
      if (Object.keys(wide).length > 0) ask(", a year", wide, 3_000);
      for (const filter of known)
        if (filter.type === "search" || filter.type === "text") {
          // Of nobody's: every row is looked at before it is known.
          ask(`, one ${filter.label}`, { ...wide, [filter.key]: "Kimsenin" });
          // And of a product there is: what is quick to find nothing may be slow to find it.
          if (filter.key === "product")
            ask(`, a real ${filter.label}`, {
              ...wide,
              [filter.key]: last["name"] as string,
            });
        } else if (filter.type === "choice")
          for (const { label, value } of filter.options ?? [])
            ask(`, ${label}`, { ...wide, [filter.key]: value });
    }
    process.stdout.write(`${JSON.stringify({ rows, ...taken }, null, 2)}\n`);
    expect(over).toEqual([]);
  });
});
