import type { OperationEvent } from "@handijitcom/engine-manufacturing-and-erp";
import {
  operationCode,
  scanCode,
} from "@handijitcom/engine-manufacturing-and-erp";
import { describe, expect, it } from "vitest";

import { readLog } from "../../lib/sqlite/production/log";
import type { LogLine } from "../../lib/sqlite/production/log";
import { minute, ONE, tableShop } from "../support/shop";

/** An order for a hundred tables, released with nothing in stock. */
const working = () => {
  const world = tableShop();
  const { id } = world.order(100);
  world.shop.call("workorders.release", { order: id, reason: "Deneme" });
  const refusedEvent = (seq: number, event: string, values: object = {}) =>
    world.shop.refused("shopfloor.event", {
      operation: world.detail(id).operations[seq - 1]?.id,
      event,
      ...values,
    });
  return { ...world, id, refusedEvent };
};

describe("an operation's ledger", () => {
  const lines = (...events: [OperationEvent, number, number?][]): LogLine[] =>
    events.map(([event, at, qty]) => ({
      event,
      at: minute(at),
      qty: qty ?? null,
      source: "screen",
    }));

  it("adds the minutes it ran and stood, and the quantities", () => {
    expect(
      readLog(
        lines(
          ["start", 0],
          ["down_start", 10],
          ["down_end", 25],
          ["good", 30, 48 * ONE],
          ["pause", 40],
          ["resume", 60],
          ["scrap", 61, 2 * ONE],
          ["finish", 70]
        )
      ).totals
    ).toEqual({
      state: "done",
      good: 48 * ONE,
      scrap: 2 * ONE,
      runMinutes: 35,
      downMinutes: 15,
    });
    // A stand still open when it ends is counted to its end.
    expect(
      readLog(lines(["start", 0], ["down_start", 10], ["finish", 30])).totals
    ).toMatchObject({ runMinutes: 10, downMinutes: 20 });
  });

  it("says what does not follow", () => {
    const problem = (...events: [OperationEvent, number, number?][]) =>
      readLog(lines(...events)).problem;
    expect(problem(["pause", 0])).toBe(
      "Operasyon henüz başlamadı; önce Başlat."
    );
    expect(problem(["start", 0], ["start", 1])).toBe(
      "Operasyon zaten çalışıyor."
    );
    expect(problem(["start", 0], ["finish", 1], ["good", 2, 1])).toMatch(
      /yeniden Başlat/u
    );
    expect(problem(["start", 0], ["pause", 1], ["down_start", 2])).toMatch(
      /önce Devam/u
    );
  });
});

describe("an event written on the screen", () => {
  it("asks why when more is reported than was handed over, and keeps the answer", () => {
    const { detail, event, id, refusedEvent, shop } = working();
    event(id, 1, "start");
    event(id, 1, "good", { quantity: 40 });
    event(id, 2, "start");
    event(id, 2, "good", { quantity: 40 });
    expect(refusedEvent(2, "good", { quantity: ONE })).toMatchObject({
      code: "INVALID",
      message:
        "Montaj: 40 adet geldi, bu kayıtla 41 adet olur. Nedenini kısaca yazın.",
      fields: [{ field: "justification" }],
      details: { reason: "overLimit" },
    });
    event(id, 2, "good", { quantity: 1, justification: "Eski yarı mamul" });
    expect(detail(id).operations[1]).toMatchObject({ good: 41 * ONE });
    expect(
      shop.read(
        "SELECT justification FROM mfg_operation_log ORDER BY id DESC LIMIT 1"
      )
    ).toEqual([{ justification: "Eski yarı mamul" }]);
  });

  it("wants its quantity, its own kind of reason and a time that has come", () => {
    const { event, id, reason, refusedEvent } = working();
    const scrap = reason("scrap", "Çizik").id;
    event(id, 1, "start");
    expect(refusedEvent(1, "good").fields[0]?.field).toBe("quantity");
    expect(refusedEvent(1, "scrap", { quantity: ONE }).message).toBe(
      "Fire nedenini seçin."
    );
    expect(refusedEvent(1, "down_start").message).toBe("Duruş nedenini seçin.");
    expect(refusedEvent(1, "down_start", { reason: scrap }).message).toMatch(
      /başka neden/u
    );
    expect(
      refusedEvent(1, "pause", { at: "2026-12-23T09:00:00.000Z" })
    ).toMatchObject({ fields: [{ field: "at" }] });
  });

  it("is taken back by a line of its own, unless later ones stand on it", () => {
    const { detail, event, id, shop } = working();
    const start = event(id, 1, "start", { at: minute(0) });
    const wrong = event(id, 1, "good", { quantity: 84, at: minute(10) });
    event(id, 1, "finish", { at: minute(30) });
    const reverse = (line: string) => ({ event: line, reason: "Yanlış sayı" });
    expect(
      shop.refused("shopfloor.event.reverse", reverse(start))
    ).toMatchObject({ code: "WRONG_STATUS", details: { reason: "sequence" } });
    const back = shop.call<{ id: string }>(
      "shopfloor.event.reverse",
      reverse(wrong)
    );
    // The right number goes where the wrong one stood.
    event(id, 1, "good", { quantity: 48, at: minute(10) });
    expect(detail(id).operations[0]).toMatchObject({
      status: "done",
      good: 48 * ONE,
      runMinutes: 30,
    });
    for (const line of [wrong, back.id])
      expect(shop.refusal("shopfloor.event.reverse", reverse(line))).toBe(
        "WRONG_STATUS"
      );
    expect(shop.refusal("shopfloor.event.reverse", reverse("yok"))).toBe(
      "NOT_FOUND"
    );
    expect(
      shop.refusal("shopfloor.event", { operation: "yok", event: "start" })
    ).toBe("NOT_FOUND");
    expect(shop.read("SELECT COUNT(*) AS n FROM mfg_operation_log")).toEqual([
      { n: 5 },
    ]);
  });

  it("starts an order again that was done", () => {
    const { event, id, shop } = working();
    for (const seq of [1, 2]) {
      event(id, seq, "start");
      event(id, seq, "good", { quantity: 100 });
      event(id, seq, "finish");
    }
    expect(shop.get("workorders.order", id)["status"]).toBe("completed");
    event(id, 2, "start");
    expect(shop.get("workorders.order", id)["status"]).toBe("in_progress");
  });
});

describe("the workshop's cards", () => {
  type Answer = {
    state: Record<string, unknown>;
    expects: string;
    message: string;
    written: string | null;
  };
  const cards = () => {
    const world = working();
    const { shop } = world;
    const person = shop.save("staff.employee", { name: "Ayşe Usta" });
    const idle = world.reason("downtime", "Kalıp değişimi");
    const flaw = world.reason("scrap", "Çizik");
    let state: Record<string, unknown> = {};
    const scan = (code: string): Answer => {
      const answer = shop.call<Answer>("shopfloor.scan", { code, state });
      ({ state } = answer);
      return answer;
    };
    const refused = (code: string) =>
      shop.refused("shopfloor.scan", { code, state });
    return { ...world, person, idle, flaw, scan, refused };
  };

  it("write a whole job in their order", () => {
    const { detail, flaw, id, idle, person, scan, shop } = cards();
    expect(scan(operationCode("UE-0001", 1))).toMatchObject({
      expects: "command",
      message: expect.stringContaining("Kesim · UE-0001"),
    });
    expect(
      scan(scanCode("employee", person["code"] as string)).message
    ).toMatch(/^Ayşe Usta/u);
    expect(scan("CMD-BASLAT")).toMatchObject({
      message: "Başladı · Kesim · UE-0001",
      written: expect.any(String),
    });
    expect(scan("CMD-DURUS").expects).toBe("reason");
    expect(
      scan(scanCode("reason", idle["code"] as string)).written
    ).toBeTruthy();
    scan("CMD-DURUSBITTI");
    expect(scan("CMD-SAGLAM").expects).toBe("number");
    scan("NUM-4");
    scan("NUM-9");
    scan("NUM-SIL");
    // A reader on a Turkish keyboard writes the dash as a star.
    expect(scan("num*8").message).toBe("Adet: 48");
    expect(scan("NUM-ONAY").message).toBe("Sağlam 48 · Kesim · UE-0001");
    scan("CMD-FIRE");
    scan(scanCode("reason", flaw["code"] as string));
    scan("NUM-2");
    scan("NUM-ONAY");
    scan("CMD-BITIR");
    expect(detail(id).operations[0]).toMatchObject({
      status: "done",
      good: 48 * ONE,
      scrap: 2 * ONE,
    });
    expect(
      shop.read("SELECT DISTINCT source, employee_id FROM mfg_operation_log")
    ).toEqual([{ source: "scan", employee_id: person.id }]);
  });

  it("read out of their order write nothing and say what is expected", () => {
    const { flaw, id, refused, scan, shop } = cards();
    for (const code of ["CMD-BASLAT", "PER-1", "RSN-1", "NUM-1"])
      expect(refused(code)).toMatchObject({
        code: "WRONG_STATUS",
        message: "Önce föydeki operasyon barkodunu okutun.",
        details: { reason: "scanOrder", expects: "operation" },
      });
    expect(refused("8690000000001").code).toBe("NOT_FOUND");
    expect(refused("OP-UE-0001-9").code).toBe("NOT_FOUND");
    expect(refused("OP-X").code).toBe("NOT_FOUND");
    scan("OP-UE-0001-1");
    expect(refused("PER-YOK").code).toBe("NOT_FOUND");
    expect(refused("CMD-YOK").code).toBe("NOT_FOUND");
    // The ledger's own refusal reaches the reader too.
    expect(refused("CMD-BITIR").message).toBe(
      "Operasyon henüz başlamadı; önce Başlat."
    );
    scan("CMD-SAGLAM");
    expect(refused("OP-UE-0001-2").details).toMatchObject({
      expects: "number",
    });
    expect(refused("NUM-ONAY").code).toBe("INVALID");
    expect(refused("NUM-X").code).toBe("INVALID");
    expect(scan("CMD-IPTAL").message).toMatch(/^Komuttan vazgeçildi/u);
    scan("CMD-DURUS");
    expect(refused(scanCode("reason", flaw["code"] as string)).message).toBe(
      "Bu kart bir duruş nedeni değil."
    );
    scan("CMD-IPTAL");
    scan("CMD-FIRE");
    expect(refused("RSN-YOK").message).toBe("Bu kart bir fire nedeni değil.");
    scan("CMD-IPTAL");
    expect(scan("CMD-IPTAL")).toMatchObject({
      expects: "operation",
      message: "Okutma bırakıldı.",
    });
    expect(shop.call("shopfloor.scan", { code: "OP-UE-0001-1" })).toMatchObject(
      { expects: "command" }
    );
    expect(shop.read("SELECT 1 FROM mfg_operation_log")).toEqual([]);
    expect(shop.get("workorders.order", id)["status"]).toBe("released");
  });
});
