import { SETTING } from "@handijitcom/engine-manufacturing-and-erp";
import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

import { FINISHED, writeCards } from "./cards";
import type { SampleRow, Values, Work } from "./tools";
import { sampleTools, UNIT } from "./tools";

const TABLE = "Meşe yemek masası";
const CHAIR = "Meşe sandalye";
const CUPBOARD = "İki kapılı dolap";

type Line = readonly [product: string, quantity: number];
type Receipt = {
  readonly lots: readonly {
    readonly lot: string;
    readonly inspection: string | null;
  }[];
};
type Reading = {
  readonly point: number;
  readonly sample: number;
  readonly kind: string;
};

/**
 * A joiner's workshop (engine document section 10): two months of timber coming in, tables, chairs
 * and cupboards made of it and sent, with what went wrong on the way and what waits today.
 */
const WORKSHOP_SAMPLE: SampleScript = (call, context) => {
  const tools = sampleTools(call, context);
  const { add, at, day, issue, plan, receive, run, shelve, take, work } = tools;
  const { keepsLots, of, priceOf } = writeCards(tools);
  const rows = new Map<string, SampleRow>();
  const row = (name: string): SampleRow => rows.get(name) as SampleRow;
  const idOf = (name: string): string => row(name).id;

  /** An order given to a supplier; its number comes when it is approved. */
  const buy = (
    offset: number,
    name: string,
    supplier: string,
    due: number,
    lines: readonly (readonly [string, number])[],
    isDraft = false
  ): void => {
    plan(offset, "10:00", () => {
      rows.set(
        name,
        add("purchasing.order", {
          contact: of(supplier),
          date: day(offset),
          due_on: day(due),
          lines: lines.map(([product, quantity]) => ({
            product: of(product),
            quantity: quantity * UNIT,
            unit_price: priceOf(product),
          })),
        })
      );
      if (!isDraft) call("purchasing.order.confirm", { order: idOf(name) });
    });
  };
  /** `[product, quantity, days its use lasts from the receipt]`; every line of lots is one lot. */
  const arrive = (
    offset: number,
    supplier: string,
    lines: readonly (readonly [string, number, number?])[],
    order: string | null = null,
    then: (receipt: Receipt) => void = () => undefined
  ): void => {
    plan(offset, "11:00", () => {
      const receipt = call<Receipt>("stock.receipt.post", {
        contact: of(supplier),
        order: order === null ? null : idOf(order),
        date: day(offset),
        dispatchNo: `IRS${String(4_000 - offset * 7)}`,
        lines: lines.map(([product, quantity, lasts]) => ({
          product: of(product),
          quantity: quantity * UNIT,
          unitPrice: priceOf(product),
          expiresOn: lasts === undefined ? null : day(offset + lasts),
        })),
      });
      const tracked = lines.filter(([product]) => keepsLots(product));
      for (const [index, [product, quantity]] of tracked.entries())
        if (receipt.lots[index]?.inspection === null)
          shelve(of(product), receipt.lots[index].lot, quantity * UNIT);
      then(receipt);
    });
  };
  /** Writes a control's readings around the middle, or with its first sample out of it. */
  const inspect = (
    inspection: string,
    { fault = 0, middle }: { fault?: number; middle: number }
  ): void => {
    // A board is read with a caliper to its hundredth, a chair with a rule to its tenth.
    const step = middle < 100 ? UNIT / 100 : UNIT / 10;
    const readings = call<Reading[]>("quality.inspection.detail", {
      inspection,
    });
    call("quality.inspection.complete", {
      inspection,
      inspector: of("Elif Su"),
      readings: readings.map(({ kind, point, sample }) => ({
        point,
        sample,
        ...(kind === "measure"
          ? {
              value:
                Math.round(
                  ((middle +
                    (sample === 1 ? fault : 0) +
                    (sample - 2) * middle * 0.0005) *
                    UNIT) /
                    step
                ) * step,
            }
          : { ok: true }),
      })),
    });
  };
  const inspectBoards = (
    { lots }: Receipt,
    quantity: number,
    index = 0
  ): void => {
    const { inspection, lot } = lots[index] as Receipt["lots"][number];
    inspect(inspection as string, { middle: 18 });
    shelve(of("MDF 18 mm"), lot, quantity * UNIT);
  };

  // What came in.
  buy(-60, "timber", "Orman Kereste Ltd.", -58, [
    ["Meşe kereste", 460],
    ["Kayın kereste", 480],
  ]);
  arrive(
    -58,
    "Orman Kereste Ltd.",
    [
      ["Meşe kereste", 240],
      ["Meşe kereste", 220],
      ["Kayın kereste", 260],
      ["Kayın kereste", 220],
    ],
    "timber"
  );
  arrive(-57, "Levha Pazarı A.Ş.", [
    ["Kontrplak 4 mm", 40],
    ["Kontrplak 4 mm", 30],
    ["Sünger 5 cm", 45],
    ["Döşemelik kumaş", 60],
    ["PVC kenar bandı", 600],
  ]);
  arrive(-57, "Hırdavat Dünyası", [
    ["Frenli menteşe", 120],
    ["Kulp 128 mm", 60],
    ["Raf pimi", 300],
    ["Ayar ayağı", 220],
    ["Bağlantı vidası", 3_000],
    ["Dübel 8 mm", 4_000],
    ["Köşe bağlantısı", 300],
    ["Cıvata M8", 500],
    ["Somun M8", 500],
    ["Zımpara 120 kum", 400],
    ["Karton koli", 260],
    ["Streç film", 30],
  ]);
  arrive(-56, "Boya ve Kimya Ltd.", [
    ["Mat vernik", 25, 50],
    ["Mat vernik", 20, 180],
    ["Astar boya", 12, 180],
    ["Ahşap tutkalı", 25, 150],
    ["Tiner", 15],
  ]);
  arrive(
    -45,
    "Levha Pazarı A.Ş.",
    [
      ["MDF 18 mm", 24],
      ["MDF 18 mm", 22],
      ["Suntalam beyaz 18 mm", 110],
    ],
    null,
    (receipt) => {
      inspectBoards(receipt, 24);
      inspectBoards(receipt, 22, 1);
    }
  );
  arrive(-30, "Orman Kereste Ltd.", [
    ["Meşe kereste", 140],
    ["Meşe kereste", 120],
    ["Kayın kereste", 130],
    ["Kayın kereste", 110],
  ]);
  arrive(-29, "Levha Pazarı A.Ş.", [
    ["Döşemelik kumaş", 22],
    ["Döşemelik kumaş", 18],
  ]);
  // Boards thicker than the plan lets through go back.
  arrive(-20, "Levha Pazarı A.Ş.", [["MDF 18 mm", 30]], null, (receipt) => {
    const { inspection } = receipt.lots[0] as Receipt["lots"][number];
    inspect(inspection as string, { middle: 18, fault: 0.6 });
  });
  arrive(-14, "Levha Pazarı A.Ş.", [["MDF 18 mm", 30]], null, (receipt) => {
    inspectBoards(receipt, 30);
  });
  buy(-14, "chemicals", "Boya ve Kimya Ltd.", -8, [
    ["Mat vernik", 30],
    ["Astar boya", 15],
    ["Ahşap tutkalı", 20],
  ]);
  arrive(
    -9,
    "Boya ve Kimya Ltd.",
    [
      ["Mat vernik", 30, 180],
      ["Ahşap tutkalı", 20, 150],
    ],
    "chemicals"
  );
  arrive(-8, "Levha Pazarı A.Ş.", [
    ["Kontrplak 4 mm", 60],
    ["Sünger 5 cm", 30],
    ["Suntalam beyaz 18 mm", 70],
    ["Suntalam beyaz 18 mm", 50],
  ]);
  arrive(-3, "Orman Kereste Ltd.", [
    ["Meşe kereste", 100],
    ["Meşe kereste", 80],
    ["Kayın kereste", 150],
  ]);
  buy(-10, "rails", "Hırdavat Dünyası", -2, [
    ["Çekmece rayı 45 cm", 40],
    ["Frenli menteşe", 80],
  ]);
  // These wait for their control.
  arrive(-1, "Levha Pazarı A.Ş.", [["MDF 18 mm", 28]]);
  buy(
    -1,
    "timberNext",
    "Orman Kereste Ltd.",
    12,
    [
      ["Meşe kereste", 300],
      ["Kayın kereste", 200],
    ],
    true
  );

  /** The orders that make what a customer ordered, by the names their lines are given. */
  const makeFor = (
    offset: number,
    time: string,
    customerOrder: string,
    names: readonly (readonly [name: string, quantity: number, due: number])[]
  ): void => {
    plan(offset, time, () => {
      const { orders } = call<{ orders: { id: string }[] }>(
        "orders.order.createWorkOrders",
        { order: idOf(customerOrder) }
      );
      for (const [index, [name, quantity, due]] of names.entries()) {
        const {
          row: { id, version },
        } = call<{ row: SampleRow }>("workorders.order:get", orders[index]?.id);
        // The batch is larger than the order: the rest is for the shelf.
        rows.set(
          name,
          add("workorders.order", {
            id,
            version,
            planned_qty: quantity * UNIT,
            due_on: day(due),
          })
        );
      }
    });
  };
  /** An order of the workshop's own, released with everything it needs. */
  const make = (
    offset: number,
    name: string,
    product: string,
    quantity: number,
    due: number,
    more: Values = {}
  ): void => {
    plan(offset, "08:00", () => {
      rows.set(
        name,
        add("workorders.order", {
          product: of(product),
          planned_qty: quantity * UNIT,
          due_on: day(due),
          ...more,
        })
      );
    });
  };
  const start = (offset: number, name: string, reason = ""): void => {
    plan(offset, "08:15", () => {
      call("workorders.release", { order: idOf(name), reason });
      issue(idOf(name));
    });
  };
  /** What the stations did on a day, people and reasons by their names. */
  const did = (
    offset: number,
    name: string,
    ...done: readonly Work[]
  ): void => {
    plan(offset, "18:00", () => {
      for (const { by, scrap, stop, ...step } of done)
        work(idOf(name), offset, {
          ...step,
          by: of(by),
          ...(scrap === undefined ? {} : { scrap: [scrap[0], of(scrap[1])] }),
          ...(stop === undefined ? {} : { stop: [stop[0], of(stop[1])] }),
        });
    });
  };
  const store = (
    offset: number,
    name: string,
    product: string,
    quantity: number
  ): void => {
    plan(offset, "18:30", () => {
      rows.set(`${name}.lot`, {
        id: receive(idOf(name), of(product), quantity),
        version: 1,
      });
    });
  };
  const close = (offset: number, name: string): void => {
    plan(offset, "18:45", () => {
      call("workorders.close", { order: idOf(name) });
    });
  };

  type Pending = SampleRow & { readonly plan_name: string };
  /** The control that waits, of a product or of an order's work. */
  const check = (
    offset: number,
    time: string,
    seen: { middle: number; fault?: number }
  ): void => {
    plan(offset, time, () => {
      const [waiting] = call<{ rows: Pending[] }>("quality.inspection:list", {
        filters: { result: ["pending"] },
        limit: 1,
      }).rows;
      inspect(waiting?.id as string, seen);
    });
  };
  const waitingFault = (): SampleRow =>
    call<{ rows: SampleRow[] }>("quality.nonconformity:list", {
      filters: { status: ["open"] },
      limit: 1,
    }).rows[0] as SampleRow;

  /** Sends the second operation of an order to the firm that varnishes. */
  const send = (
    offset: number,
    name: string,
    order: string,
    quantity: number,
    expected: number,
    dispatchNo: string
  ): void => {
    plan(offset, "09:00", () => {
      rows.set(
        name,
        call<SampleRow>("outsourcing.send", {
          operation: tools.detail(idOf(order)).operations[1]?.id,
          contact: of("Parlak Boya Atölyesi"),
          quantity: quantity * UNIT,
          sentOn: day(offset),
          expectedOn: day(expected),
          unitPrice: 24_000,
          dispatchNo,
        })
      );
    });
  };
  const comeBack = (
    offset: number,
    name: string,
    good: number,
    [scrap, reason]: readonly [number, string] = [0, ""]
  ): void => {
    plan(offset, "15:00", () => {
      call("outsourcing.return", {
        job: idOf(name),
        good: good * UNIT,
        scrap: scrap * UNIT,
        reason: scrap === 0 ? null : of(reason),
        on: day(offset),
      });
    });
  };

  const sell = (
    offset: number,
    name: string,
    customer: string,
    due: number,
    lines: readonly Line[],
    isDraft = false
  ): void => {
    plan(offset, "14:00", () => {
      rows.set(
        name,
        add("orders.order", {
          contact: of(customer),
          date: day(offset),
          due_on: day(due),
          lines: lines.map(([product, quantity]) => ({
            product: of(product),
            quantity: quantity * UNIT,
            unit_price: (FINISHED[product] as number) * UNIT,
            vat_rate: 2_000,
          })),
        })
      );
      if (!isDraft) call("orders.order.confirm", { order: idOf(name) });
    });
  };
  const ship = (
    offset: number,
    order: string,
    plate: string,
    lines: readonly Line[],
    pallet?: string
  ): void => {
    plan(offset, "15:00", () => {
      call("orders.shipment.post", {
        contact: row(order)["contact"],
        order: idOf(order),
        date: day(offset),
        plate,
        driver: "Cem Uçar",
        lines: lines.flatMap(([product, quantity]) =>
          take(of(product), quantity * UNIT).map((line) => ({
            product: of(product),
            ...line,
          }))
        ),
        packages: pallet === undefined ? [] : [idOf(pallet)],
      });
    });
  };
  const fill = (box: string, product: string, quantity: number): void => {
    for (const line of take(of(product), quantity * UNIT))
      call("trace.package.scanIn", {
        package: box,
        product: of(product),
        ...line,
      });
  };
  /** A box of a product, closed. */
  const pack = (
    product: string,
    quantity: number,
    parent: string | null = null
  ): void => {
    const { id } = add("trace.package", { kind: "box", parent });
    fill(id, product, quantity);
    call("trace.package.close", { package: id });
  };

  const serve = (
    offset: number,
    machine: string,
    name: string,
    done: string
  ): void => {
    plan(offset, "19:30", () => {
      const { plans } = call<{ plans: { id: string; name: string }[] }>(
        "equipment.detail",
        { equipment: of(machine) }
      );
      call("equipment.maintenance.complete", {
        plan: plans.find((each) => each.name === name)?.id,
        doneOn: day(offset),
        work: done,
        by: "Cem Uçar",
      });
    });
  };
  /** A machine that stopped at ten in the morning; without its minutes it still does. */
  const breakDown = (
    offset: number,
    machine: string,
    description: string,
    minutes?: number,
    done?: string
  ): void => {
    plan(offset, "17:30", () => {
      const { id } = add("equipment.breakdown", {
        equipment: of(machine),
        description,
        reported_at: at(offset, "10:00"),
        reported_by: of("Cem Uçar"),
      });
      if (minutes !== undefined)
        call("equipment.breakdown.fix", {
          breakdown: id,
          at: new Date(
            Date.parse(at(offset, "10:00")) + minutes * 60_000
          ).toISOString(),
          work: done,
          by: "Cem Uçar",
        });
    });
  };

  // What was made: the parts first.
  make(-54, "tops", "Masa tablası", 40, -48);
  start(-54, "tops");
  did(-53, "tops", {
    seq: 1,
    by: "Ali Usta",
    from: "08:30",
    minutes: 355,
    good: 39,
    scrap: [1, "Malzeme hatası"],
  });
  did(-52, "tops", {
    seq: 2,
    by: "Hasan Çetin",
    from: "08:30",
    minutes: 262,
    good: 39,
  });
  store(-52, "tops", "Masa tablası", 39);
  close(-52, "tops");

  make(-54, "legs", "Masa ayağı", 170, -48);
  start(-54, "legs");
  did(-52, "legs", {
    seq: 1,
    by: "Ali Usta",
    from: "08:30",
    minutes: 280,
    good: 168,
    scrap: [2, "Ölçü hatası"],
  });
  did(-51, "legs", {
    seq: 2,
    by: "Hasan Çetin",
    from: "08:30",
    minutes: 372,
    good: 166,
    scrap: [2, "Ayar firesi"],
    stop: [25, "Ayar"],
  });
  store(-51, "legs", "Masa ayağı", 166);
  close(-51, "legs");

  make(-50, "frames", "Sandalye iskeleti", 124, -44);
  start(-50, "frames");
  did(-49, "frames", {
    seq: 1,
    by: "Ali Usta",
    from: "08:15",
    minutes: 275,
    good: 123,
    scrap: [1, "Malzeme hatası"],
  });
  did(-48, "frames", {
    seq: 2,
    by: "Hasan Çetin",
    from: "08:15",
    minutes: 338,
    good: 122,
    scrap: [1, "Ayar firesi"],
    stop: [40, "Arıza"],
  });
  store(-48, "frames", "Sandalye iskeleti", 122);
  close(-48, "frames");

  make(-50, "seats", "Sandalye oturağı", 124, -44);
  start(-50, "seats");
  did(-47, "seats", {
    seq: 1,
    by: "Ali Usta",
    from: "08:30",
    minutes: 140,
    good: 124,
  });
  did(-46, "seats", {
    seq: 2,
    by: "Zeynep Arı",
    from: "08:30",
    minutes: 335,
    good: 122,
    scrap: [2, "Yüzey hatası"],
    stop: [30, "Planlı mola"],
  });
  store(-46, "seats", "Sandalye oturağı", 122);
  close(-46, "seats");

  // The varnish of the tables was a firm's: the workshop's booth was full.
  makeFor(-44, "08:00", "cafe", [
    ["tables", 30, -36],
    ["chairs", 110, -30],
  ]);
  start(-44, "tables");
  did(-43, "tables", {
    seq: 1,
    by: "Zeynep Arı",
    from: "08:30",
    minutes: 540,
    good: 30,
  });
  send(-42, "varnishedOut", "tables", 30, -39, "A-1182");
  comeBack(-39, "varnishedOut", 30);
  did(-38, "tables", {
    seq: 3,
    by: "Elif Su",
    from: "09:00",
    minutes: 215,
    good: 30,
  });
  store(-38, "tables", TABLE, 30);
  check(-38, "19:00", { middle: 1_600 });
  close(-37, "tables");

  start(-36, "chairs");
  did(-35, "chairs", {
    seq: 1,
    by: "Zeynep Arı",
    from: "08:15",
    minutes: 455,
    good: 109,
    scrap: [1, "Ölçü hatası"],
    stop: [20, "Malzeme yok"],
  });
  check(-35, "19:00", { middle: 450 });
  did(-34, "chairs", {
    seq: 2,
    by: "Murat Bal",
    from: "08:30",
    minutes: 365,
    good: 108,
    scrap: [1, "Yüzey hatası"],
  });
  did(-33, "chairs", {
    seq: 3,
    by: "Elif Su",
    from: "08:30",
    minutes: 172,
    good: 108,
  });
  store(-33, "chairs", CHAIR, 108);
  close(-32, "chairs");
  // Chairs looked at again off the shelf; the last ones stood too high.
  for (const [offset, fault] of [
    [-32, 0],
    [-31, 0],
    [-27, 0],
    [-24, 4],
  ] as const) {
    plan(offset, "13:00", () => {
      call("quality.inspection.start", {
        plan: of("Sandalye montaj kontrolü"),
      });
    });
    check(offset, "14:00", { middle: 450, fault });
  }
  plan(-24, "16:00", () => {
    call("quality.nonconformity.decide", {
      nonconformity: waitingFault().id,
      decision: "rework",
      note: "Ayaklar 4 mm kısaltılacak",
    });
  });
  check(-23, "11:00", { middle: 450 });

  make(-13, "bodies", "Dolap gövdesi", 12, -6);
  start(-13, "bodies");
  did(-12, "bodies", {
    seq: 1,
    by: "Ali Usta",
    from: "08:30",
    minutes: 172,
    good: 12,
  });
  did(-10, "bodies", {
    seq: 2,
    by: "Hasan Çetin",
    from: "08:30",
    minutes: 104,
    good: 12,
  });
  store(-10, "bodies", "Dolap gövdesi", 12);

  make(-6, "doors", "Dolap kapağı", 24, 2, { priority: 5 });
  start(-6, "doors");
  did(-5, "doors", {
    seq: 1,
    by: "Ali Usta",
    from: "08:30",
    minutes: 118,
    good: 24,
  });
  send(-4, "doorsOut", "doors", 14, -1, "A-1240");
  comeBack(-2, "doorsOut", 9, [1, "Yüzey hatası"]);

  make(-2, "nextBodies", "Dolap gövdesi", 10, 6);
  plan(-1, "09:00", () => {
    call("workorders.release", { order: idOf("nextBodies") });
  });
  make(-9, "givenUp", CHAIR, 10, 5);
  plan(-8, "09:00", () => {
    call("workorders.release", { order: idOf("givenUp") });
  });
  plan(-7, "09:00", () => {
    call("workorders.cancel", {
      order: idOf("givenUp"),
      reason: "Müşteri vazgeçti",
    });
  });

  // What was wanted, and sent.
  sell(-56, "shop", "Yıldız Mobilya Mağazası", -34, [
    [TABLE, 12],
    [CHAIR, 48],
  ]);
  ship(-29, "shop", "41 ABC 123", [
    [TABLE, 12],
    [CHAIR, 48],
  ]);
  sell(-50, "cafe", "Kafe Çınar", -26, [
    [TABLE, 10],
    [CHAIR, 36],
  ]);
  plan(-25, "10:00", () => {
    const pallet = add("trace.package", { kind: "pallet" });
    for (let box = 0; box < 2; box += 1) pack(TABLE, 5, pallet.id);
    call("trace.package.close", { package: pallet.id });
    rows.set("pallet", pallet);
  });
  ship(-25, "cafe", "41 ABC 123", [[CHAIR, 36]], "pallet");
  sell(-33, "gone", "Bahar Anaokulu", -5, [[CHAIR, 30]]);
  plan(-28, "10:00", () => {
    call("orders.order.cancel", {
      order: idOf("gone"),
      reason: "Müşteri vazgeçti",
    });
  });
  sell(-12, "ready", "Atölye Ev Tasarım", 4, [[CHAIR, 20]]);
  sell(-8, "hotel", "Deniz Otelcilik A.Ş.", 9, [[TABLE, 15]]);
  sell(-7, "cupboards", "Bahar Anaokulu", 11, [[CUPBOARD, 10]]);
  sell(-6, "late", "Kafe Çınar", -1, [[CHAIR, 30]]);
  sell(-1, "asked", "Yıldız Mobilya Mağazası", 25, [[CHAIR, 60]], true);
  makeFor(-5, "09:00", "hotel", [["hotelTables", 7, 9]]);
  makeFor(-5, "09:00", "cupboards", [["newCupboards", 10, 11]]);
  // Four of the seven are back from the varnish and on the shelf, three are still there.
  start(-4, "hotelTables");
  did(-4, "hotelTables", {
    seq: 1,
    by: "Zeynep Arı",
    from: "09:00",
    minutes: 138,
    good: 7,
  });
  send(-3, "hotelFirst", "hotelTables", 4, -2, "A-1247");
  comeBack(-2, "hotelFirst", 4);
  did(-2, "hotelTables", {
    seq: 3,
    by: "Elif Su",
    from: "15:30",
    minutes: 32,
    good: 4,
    isLeft: true,
  });
  store(-2, "hotelTables", TABLE, 4);
  check(-2, "19:00", { middle: 1_600 });
  send(-2, "hotelRest", "hotelTables", 3, 3, "A-1251");

  // What went wrong, and what was done about it.
  plan(-19, "10:00", () => {
    const fault = waitingFault();
    call("quality.nonconformity.decide", {
      nonconformity: fault.id,
      decision: "return_to_supplier",
      note: "Kalınlık sınırın üstünde",
    });
    rows.set("boards", fault);
  });
  plan(-18, "10:00", () => {
    rows.set(
      "boardAction",
      add("quality.action", {
        subject: "Levha kalınlığı sınırın üstünde geliyor",
        nonconformity: idOf("boards"),
        owner: of("Elif Su"),
        due_on: day(-12),
      })
    );
  });
  plan(-13, "15:00", () => {
    call("quality.action.complete", {
      action: idOf("boardAction"),
      cause: "Tedarikçi levhayı başka üreticiden almış",
      work: "Sipariş formuna kalınlık sınırı yazıldı",
      doneOn: day(-13),
    });
  });
  plan(-11, "15:00", () => {
    call("quality.action.check", {
      action: idOf("boardAction"),
      isEffective: true,
      note: "Son gelen levhalar sınırlar içinde",
      checkedOn: day(-11),
    });
  });
  plan(-15, "11:00", () => {
    const complaint = add("quality.nonconformity", {
      origin: "customer",
      product: of(TABLE),
      lot: idOf("tables.lot"),
      quantity: UNIT,
      contact: of("Kafe Çınar"),
      description: "Bir masanın verniği kabarmış",
    });
    add("quality.action", {
      subject: "Dışarıda verniklenen masada kabarma",
      nonconformity: complaint.id,
      owner: of("Murat Bal"),
      due_on: day(-1),
    });
  });

  // The machines.
  serve(-48, "Panel testere", "Bıçak bileme", "Bıçaklar bilendi");
  serve(-32, "Panel testere", "Yağlama", "Raylar ve mil yağlandı");
  serve(-33, "Boya kabini", "Filtre değişimi", "Filtreler değişti");
  breakDown(
    -48,
    "CNC freze",
    "Mil ısındı, durdu",
    40,
    "Soğutma hortumu değişti"
  );
  breakDown(-33, "Pnömatik pres", "Hava kaçırıyor", 95, "Conta değişti");
  breakDown(
    -11,
    "Panel testere",
    "Acil durdurma takılı kaldı",
    25,
    "Buton değişti"
  );
  breakDown(-1, "Kompresör", "Basınç tutmuyor");

  // The warehouse and the costs.
  plan(-53, "20:00", () => {
    call("costing.standard.recompute");
  });
  plan(-40, "17:00", () => {
    const [line] = take(of("Sünger 5 cm"), 2 * UNIT);
    call("stock.dispose", {
      product: of("Sünger 5 cm"),
      ...line,
      reason: "damaged",
      note: "Islanmış",
    });
  });
  plan(-26, "17:00", () => {
    const { [SETTING.warehouses]: places } = call<
      Readonly<Record<string, { readonly value: { readonly raw: string } }>>
    >("core.settings.get", { keys: [SETTING.warehouses] });
    call("stock.count.post", {
      warehouse: places?.value.raw,
      lines: [{ product: of("Kulp 128 mm"), lot: null, counted: 58 * UNIT }],
    });
  });
  plan(-7, "20:00", () => {
    call("costing.standard.recompute");
  });

  // Today.
  did(0, "doors", { seq: 2, by: "Murat Bal", good: 5, isLeft: true });
  plan(0, "10:00", () => {
    pack(CHAIR, 4);
    const box = add("trace.package", { kind: "box" });
    fill(box.id, CHAIR, 2);
  });
  run();
};

export { WORKSHOP_SAMPLE };
