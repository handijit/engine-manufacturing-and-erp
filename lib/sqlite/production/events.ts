import type {
  OperationEvent,
  OutsourceStatus,
} from "@handijitcom/engine-manufacturing-and-erp";

import { today } from "@handijitcom/date";

import { said } from "../goods";
import type { Equipment } from "../equipment";
import { refuse } from "../kit";
import { OPERATION_SOURCE } from "../quality";
import type { Quality } from "../quality";
import type { MfgWorld, StoredRow } from "../world";
import type { OperationRow, Production } from "./orders";
import type { OrderSteps } from "./steps";

type LogRow = StoredRow & {
  readonly operation_id: string;
  readonly event: OperationEvent;
  readonly at: string;
  readonly qty: number | null;
  readonly reason_id: string | null;
  readonly employee_id: string | null;
  readonly source: "scan" | "screen" | "outsource";
  readonly outsource_id: string | null;
  readonly reverses_id: string | null;
};

type EventInput = {
  readonly operation: string;
  readonly event: OperationEvent;
  readonly quantity?: number | null | undefined;
  readonly reason?: string | null | undefined;
  readonly justification?: string | undefined;
  readonly employee?: string | null | undefined;
  /** When it happened; default now. */
  readonly at?: string | undefined;
  readonly source: LogRow["source"];
  readonly outsource?: string;
};

type OperationEvents = {
  /** Writes one event; answers its id. */
  readonly write: (input: EventInput) => string;
  /** Takes one back with a line of its own; answers the reversing line's id. */
  readonly reverse: (id: string, why: string) => string;
  /** The quantity an operation may report before a reason is asked, and what it reported. */
  readonly limitOf: (operation: OperationRow) => {
    readonly handed: number;
    readonly reported: number;
  };
  /** What a firm brought back of a job, sound or not, and when it last did. */
  readonly backOf: (job: string) => {
    readonly back: number;
    readonly last: string | null;
  };
};

type EventParts = {
  readonly equipment: Equipment;
  readonly production: Production;
  readonly quality: Quality;
  readonly steps: OrderSteps;
};

const COUNTED: ReadonlySet<string> = new Set(["good", "scrap"]);
/** The kind of reason each event asks for. */
const REASON_OF: Readonly<Partial<Record<OperationEvent, string>>> = {
  scrap: "scrap",
  down_start: "downtime",
};

type JobRow = StoredRow & {
  readonly code: string;
  readonly operation_id: string;
  readonly sent_qty: number;
  readonly sent_on: string;
  readonly status: OutsourceStatus;
};

/** An event (`g`) that was not taken back and takes none back itself. */
const STANDS = `g.reverses_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM mfg_operation_log r WHERE r.reverses_id = g.id)`;

/** The ledger of what happens at the stations: lines are added, never changed. */
const createOperationEvents = (
  world: MfgWorld,
  { equipment, production, quality, steps }: EventParts
): OperationEvents => {
  const { clock, headOf, read, store } = world;
  const log = store<LogRow>("operation_log");
  const jobs = store<JobRow>("outsource");
  const backOf: OperationEvents["backOf"] = (id) =>
    read.one<{ back: number; last: string | null }>(
      `SELECT IFNULL(SUM(g.qty), 0) AS back, MAX(g.at) AS last FROM mfg_operation_log g
        WHERE g.outsource_id = ? AND ${STANDS}`,
      id
    ) as { back: number; last: string | null };
  /** Works out how much of a job is back from the ledger; what an operation waits for follows. */
  const refreshJob = (id: string | null): void => {
    if (id === null) return;
    const job = jobs.get(id) as JobRow;
    const { back, last } = backOf(id);
    jobs.update(id, job.version, {
      returned_on: last === null ? null : today({ now: Date.parse(last) }),
      status:
        back === 0
          ? "sent"
          : back < job.sent_qty
            ? "partly_returned"
            : "returned",
    });
  };
  const limitOf: OperationEvents["limitOf"] = (operation) => {
    const { good, scrap } = production.totalsOf(operation.id);
    return { handed: production.handedTo(operation), reported: good + scrap };
  };
  const reasonOf = (
    event: OperationEvent,
    id: string | null
  ): string | null => {
    const kind = REASON_OF[event];
    if (kind === undefined) return null;
    if (id === null)
      return refuse(
        "INVALID",
        kind === "scrap" ? "Fire nedenini seçin." : "Duruş nedenini seçin.",
        { field: "reason" }
      );
    if (
      read.one(
        "SELECT 1 FROM mfg_reason WHERE id = ? AND kind = ? AND deleted_at IS NULL",
        id,
        kind
      ) === undefined
    )
      refuse("INVALID", "Bu neden bu kayıt için değil; başka neden seçin.", {
        field: "reason",
      });
    return id;
  };
  return {
    limitOf,
    backOf,
    write: ({
      at = clock.now(),
      employee = null,
      event,
      justification = "",
      operation: id,
      outsource = null,
      quantity = null,
      reason = null,
      source,
    }) => {
      const operation = production.operation(id);
      const order = production.openOrder(operation.work_order_id);
      if (Date.parse(at) > Date.parse(clock.now()))
        refuse("INVALID", "Kayıt ileri bir saate yazılmaz.", { field: "at" });
      const isCounted = COUNTED.has(event);
      if (isCounted) {
        if (quantity === null)
          return refuse("INVALID", "Adedi yazın.", { field: "quantity" });
        const { handed, reported } = limitOf(operation);
        if (reported + quantity > handed && justification === "") {
          const head = headOf(order.product_id);
          refuse(
            "INVALID",
            `${operation.name}: ${said(handed, head)} geldi, bu kayıtla ${said(reported + quantity, head)} olur. Nedenini kısaca yazın.`,
            {
              field: "justification",
              details: {
                reason: "overLimit",
                handed,
                reported: reported + quantity,
              },
            }
          );
        }
      }
      const { id: line } = log.insert({
        operation_id: id,
        event,
        at,
        qty: isCounted ? quantity : null,
        reason_id: reasonOf(event, reason),
        justification,
        employee_id: employee,
        source,
        outsource_id: outsource,
      });
      refreshJob(outsource);
      const before = production.totalsOf(id).runMinutes;
      production.refresh(order.id);
      // What a firm did wore none of the workshop's machines.
      if (source !== "outsource")
        equipment.used({
          line,
          operation: id,
          station: operation.workcenter_id,
          minutes: production.totalsOf(id).runMinutes - before,
          quantity: isCounted ? (quantity as number) : 0,
        });
      if (event === "start")
        quality.expect({
          product: order.product_id,
          stage: "in_process",
          operation: operation.name,
          source: { type: OPERATION_SOURCE, id },
        });
      steps.settle(order.id);
      return line;
    },
    reverse: (id, why) => {
      const line = log.get(id) ?? refuse("NOT_FOUND", "Kayıt bulunamadı.");
      const operation = production.operation(line.operation_id);
      const order = production.openOrder(operation.work_order_id);
      if (
        line.reverses_id !== null ||
        read.one(
          "SELECT 1 FROM mfg_operation_log WHERE reverses_id = ?",
          id
        ) !== undefined
      )
        refuse("WRONG_STATUS", "Bu kayıt zaten geri alındı.");
      const { id: back } = log.insert({
        operation_id: line.operation_id,
        event: line.event,
        at: clock.now(),
        qty: line.qty,
        reason_id: line.reason_id,
        justification: why,
        employee_id: line.employee_id,
        source: line.source,
        outsource_id: line.outsource_id,
        reverses_id: line.id,
      });
      refreshJob(line.outsource_id);
      const before = production.totalsOf(operation.id).runMinutes;
      production.refresh(order.id);
      equipment.givenBack({
        line: line.id,
        by: back,
        operation: operation.id,
        station: operation.workcenter_id,
        minutes: production.totalsOf(operation.id).runMinutes - before,
      });
      if (
        line.event === "start" &&
        read.one(
          `SELECT 1 FROM mfg_operation_log g WHERE g.operation_id = ? AND g.event = 'start' AND ${STANDS}`,
          operation.id
        ) === undefined
      )
        quality.drop([operation.id]);
      const received = production.receivedOf(order.id);
      if (received > production.goodOf(order.id))
        refuse(
          "WRONG_STATUS",
          "Bu sağlamlar depoya girdi. Önce mamul girişini geri alın."
        );
      return back;
    },
  };
};

export type { EventInput, JobRow, LogRow, OperationEvents };
export { createOperationEvents, STANDS };
