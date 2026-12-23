import { minute, ONE, tableShop } from "./shop";
import type { Row } from "./shop";

const TODAY = "2026-12-22";

/** A workshop with something behind every report and paper: made, bought, sent, wrong, broken. */
const workshop = () => {
  const world = tableShop();
  const { cut, detail, event, mount, order, reason, shop, table, top } = world;
  const staff = shop.save("staff.employee", { name: "Ali Usta" });
  const by = { employee: staff.id };
  shop.stockIn(world.screw, 500, { price: 1 });
  shop.save("catalog.product", { critical: 900 * ONE }, world.screw);
  const wood = shop.firm("Orman A.Ş.", "supplier");
  shop.save("quality.plan", {
    name: "Tabla girişi",
    product: top.id,
    stage: "incoming",
    points: [{ name: "Yüzey", kind: "attribute" }],
  });
  const receipt = shop.call<{
    lots: { lot: string; inspection: string }[];
  }>("stock.receipt.post", {
    contact: wood.id,
    date: TODAY,
    dispatchNo: "IRS-1",
    lines: ["T-1", "T-2"].map((lotNo) => ({
      product: top.id,
      quantity: 20 * ONE,
      unitPrice: 50 * ONE,
      lotNo,
    })),
  });
  const [good, bad] = receipt.lots as [
    (typeof receipt.lots)[number],
    (typeof receipt.lots)[number],
  ];
  for (const [lot, ok] of [
    [good, true],
    [bad, false],
  ] as const)
    shop.call("quality.inspection.complete", {
      inspection: lot.inspection,
      inspector: staff.id,
      readings: shop
        .call<{ point: number; sample: number }[]>(
          "quality.inspection.detail",
          { inspection: lot.inspection }
        )
        .map(({ point, sample }) => ({ point, sample, ok })),
    });
  const [fault] = shop.rows("quality.nonconformity") as [Row];
  shop.save("quality.action", {
    subject: "Tabla çizik geliyor",
    nonconformity: fault.id,
    owner: staff.id,
    due_on: "2026-12-20",
  });

  const customer = shop.firm("Yıldız Mobilya");
  const sale = shop.save("orders.order", {
    contact: customer.id,
    date: TODAY,
    due_on: TODAY,
    lines: [{ product: table.id, quantity: 10 * ONE }],
  });
  shop.call("orders.order.confirm", { order: sale.id });
  shop.call("orders.order.createWorkOrders", { order: sale.id });
  const [made] = shop.rows("workorders.order") as [Row];
  shop.call("workorders.release", { order: made.id, reason: "Deneme" });
  const material = (name: string) =>
    detail(made.id).materials.find((each) => each.name === name)?.material;
  shop.call("workorders.issue", {
    order: made.id,
    lines: [
      { material: material("Tabla"), lot: good.lot, quantity: 10 * ONE },
      { material: material("Vida"), lot: null, quantity: 40 * ONE },
    ],
  });
  const saw = shop.save("equipment.equipment", {
    name: "Testere",
    workcenter: cut.id,
    plans: [
      {
        name: "Yağlama",
        interval: 1,
        interval_unit: "month",
        start_on: "2026-11-01",
      },
    ],
  });
  const drill = shop.save("equipment.equipment", {
    name: "Matkap",
    workcenter: mount.id,
  });
  const broken = shop.save("equipment.breakdown", {
    equipment: drill.id,
    description: "Motor durdu",
    reported_at: "2026-12-22T06:00:00.000Z",
  });
  shop.call("equipment.breakdown.fix", {
    breakdown: broken.id,
    at: "2026-12-22T07:30:00.000Z",
    work: "Kömür değişti",
    by: "Servis",
  });
  event(made.id, 1, "start", { ...by, at: minute(0) });
  event(made.id, 1, "down_start", {
    ...by,
    at: minute(10),
    reason: reason("downtime", "Ayar").id,
  });
  event(made.id, 1, "down_end", { ...by, at: minute(25) });
  event(made.id, 1, "good", { ...by, quantity: 8, at: minute(30) });
  const slip = event(made.id, 1, "good", { ...by, quantity: 1 });
  shop.call("shopfloor.event.reverse", { event: slip, reason: "Yanlış" });
  event(made.id, 1, "scrap", {
    ...by,
    quantity: 2,
    at: minute(30),
    reason: reason("scrap", "Çizik").id,
  });
  event(made.id, 1, "finish", { ...by, at: minute(40) });
  const plan = shop.call<{ plans: { id: string }[] }>("equipment.detail", {
    equipment: saw.id,
  }).plans[0];
  return { ...world, customer, good, made, mount, order, plan, sale, wood };
};
type Workshop = ReturnType<typeof workshop>;

export type { Workshop };
export { TODAY, workshop };
