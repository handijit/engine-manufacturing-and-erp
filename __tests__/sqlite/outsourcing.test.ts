import { describe, expect, it } from "vitest";

import { minute, ONE, tableShop } from "../support/shop";
import type { OrderDetail, Row } from "../support/shop";

const JOB = "outsourcing.job";
const TODAY = "2026-12-22";

/** An order of fifty whose cutting is done: the mounting goes to a firm. */
const away = () => {
  const world = tableShop();
  const { detail, event, order, shop } = world;
  const { id } = order(50);
  shop.call("workorders.release", { order: id, reason: "Deneme" });
  event(id, 1, "start", { at: minute(0) });
  event(id, 1, "good", { quantity: 50, at: minute(10) });
  event(id, 1, "finish", { at: minute(10) });
  const vendor = shop.firm("Montaj Ltd.", "subcontractor");
  const mounting = () =>
    detail(id).operations[1] as OrderDetail["operations"][number];
  const asked = (quantity: number, values: object = {}) => ({
    operation: mounting().id,
    contact: vendor.id,
    quantity: quantity * ONE,
    sentOn: "2026-12-20",
    ...values,
  });
  const send = (quantity: number, values: object = {}) =>
    shop.call<Row>("outsourcing.send", asked(quantity, values));
  const scrap = world.reason("scrap", "Çizik").id;
  const returned = (job: Row, good: number, bad = 0, values: object = {}) => ({
    job: job.id,
    good: good * ONE,
    scrap: bad * ONE,
    ...(bad === 0 ? {} : { reason: scrap }),
    on: TODAY,
    ...values,
  });
  const back = (job: Row, good: number, bad = 0, values: object = {}) =>
    shop.call<Row>("outsourcing.return", returned(job, good, bad, values));
  const refusedBack = (job: Row, good: number, bad = 0, values: object = {}) =>
    shop.refused("outsourcing.return", returned(job, good, bad, values));
  return { ...world, id, vendor, mounting, asked, send, back, refusedBack };
};

describe("an operation at a firm", () => {
  it("comes back in parts, and its operation is done with the last (S09)", () => {
    const { back, id, mounting, refusedBack, send, shop, vendor } = away();
    const job = send(50, {
      expectedOn: "2026-12-21",
      unitPrice: 1_500,
      dispatchNo: "A-1",
      note: "Dikkatli",
    });
    expect(job).toMatchObject({
      code: "FS-0001",
      vendor: vendor.id,
      vendor_name: "Montaj Ltd.",
      order_code: "UE-0001",
      operation_name: "Montaj",
      sent_qty: 50 * ONE,
      status: "sent",
      is_late: true,
      dispatch_no: "A-1",
    });
    expect(mounting().status).toBe("outsourced");
    expect(
      shop.refused("workorders.cancel", { order: id, reason: "x" }).message
    ).toMatch(/fasonda işi var/u);
    expect(back(job, 30, 2, { on: "2026-12-21" })).toMatchObject({
      good_qty: 30 * ONE,
      scrap_qty: 2 * ONE,
      status: "partly_returned",
      returned_on: "2026-12-21",
    });
    expect(mounting()).toMatchObject({
      status: "outsourced",
      good: 30 * ONE,
      scrap: 2 * ONE,
    });
    expect(refusedBack(job, 19)).toMatchObject({
      message: "FS-0001: firmada 18 adet kaldı, 19 adet yazdınız.",
      details: { still: 18 * ONE },
    });
    expect(back(job, 18)).toMatchObject({
      status: "returned",
      returned_on: TODAY,
      is_late: false,
    });
    expect(mounting()).toMatchObject({ status: "done", good: 48 * ONE });
    const { left, returns } = shop.call<{
      left: number;
      returns: { id: string; event: string; isReversed: boolean }[];
    }>("outsourcing.detail", { job: job.id });
    expect(left).toBe(0);
    expect(returns).toHaveLength(3);
    // A wrong return is taken back on its own line; the job waits again.
    const last = returns[0] as { id: string };
    shop.call("shopfloor.event.reverse", { event: last.id, reason: "Yanlış" });
    expect(shop.get(JOB, job.id)).toMatchObject({
      status: "partly_returned",
      returned_on: "2026-12-21",
    });
    expect(mounting().status).toBe("outsourced");
    expect(shop.call("outsourcing.detail", { job: job.id })).toMatchObject({
      left: 18 * ONE,
      returns: [{ isReversed: true }, {}, {}],
    });
  });

  it("knows the stations a firm stands behind", () => {
    const { order, mount, shop } = tableShop();
    shop.save("bom.workcenter", { is_outsource: true }, mount);
    const { id } = order(1);
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    expect(shop.call("workorders.detail", { order: id })).toMatchObject({
      operations: [{ isOutsource: false }, { isOutsource: true }],
    });
  });

  it("keeps what is left here to be done here", () => {
    const { asked, back, event, id, mounting, send, shop } = away();
    const job = send(30);
    expect(shop.refused("outsourcing.send", asked(21))).toMatchObject({
      message: "Montaj için gönderilebilecek 20 adet var.",
      fields: [{ field: "quantity" }],
    });
    event(id, 2, "start", { at: minute(20) });
    event(id, 2, "good", { quantity: 20, at: minute(30) });
    expect(mounting().status).toBe("running");
    event(id, 2, "finish", { at: minute(40) });
    expect(mounting().status).toBe("outsourced");
    back(job, 30);
    expect(mounting()).toMatchObject({ status: "done", good: 50 * ONE });
  });

  it("is cancelled while nothing came back", () => {
    const { back, mounting, refusedBack, send, shop } = away();
    const [job, other] = [send(10), send(10)];
    back(other, 1);
    const { returns } = shop.call<{ returns: Row[] }>("outsourcing.detail", {
      job: other.id,
    });
    const undone = { event: returns[0]?.id, reason: "Yanlış iş" };
    shop.call("shopfloor.event.reverse", undone);
    expect(shop.get(JOB, other.id)).toMatchObject({
      status: "sent",
      returned_on: null,
    });
    back(other, 1);
    const cancel = (row: Row) => ({ job: row.id });
    expect(shop.refused("outsourcing.cancel", cancel(other)).message).toMatch(
      /Önce dönüşü geri alın/u
    );
    shop.call("outsourcing.cancel", cancel(job));
    expect(shop.get(JOB, job.id)["status"]).toBe("cancelled");
    expect(shop.call("outsourcing.detail", cancel(job))).toMatchObject({
      left: 0,
    });
    expect(refusedBack(job, 1).message).toMatch(/iptal edilmiş/u);
    expect(mounting().status).toBe("outsourced");
  });

  it("wants days and quantities that can be", () => {
    const { asked, refusedBack, send, shop } = away();
    const field = (values: object) =>
      shop.refused("outsourcing.send", asked(1, values)).fields[0]?.field;
    expect(field({ sentOn: "2026-12-23" })).toBe("sentOn");
    expect(field({ expectedOn: "2026-12-19" })).toBe("expectedOn");
    const job = send(5);
    expect(refusedBack(job, 0).fields[0]?.field).toBe("good");
    for (const on of ["2026-12-19", "2026-12-23"])
      expect(refusedBack(job, 1, 0, { on }).fields[0]?.field).toBe("on");
    expect(refusedBack(job, 0, 1, { reason: null }).fields[0]?.field).toBe(
      "reason"
    );
    expect(shop.refusal("outsourcing.detail", { job: "yok" })).toBe(
      "NOT_FOUND"
    );
    expect(shop.refused(`${JOB}:save`, {}).code).toBe("WRONG_STATUS");
  });

  it("is found by its state, its firm, its order and what is late", () => {
    const { send, shop } = away();
    const late = send(5, { expectedOn: "2026-12-21" });
    send(5);
    const found = (query: object) => shop.rows(JOB, query).length;
    expect(found({ filters: { late: true } })).toBe(1);
    expect(found({ filters: { status: ["sent"] } })).toBe(2);
    expect(found({ search: "montaj" })).toBe(2);
    expect(found({ search: "ue-0001" })).toBe(2);
    shop.call("outsourcing.setDispatchNo", { job: late.id, dispatchNo: "B-7" });
    expect(found({ search: "b-7" })).toBe(1);
    shop.engine.undo.undo();
    expect(shop.get(JOB, late.id)["dispatch_no"]).toBeNull();
  });
});
