import {
  OUTPUT,
  OUTSOURCE_JOB,
} from "@handijitcom/engine-manufacturing-and-erp";
import { uniqueKey } from "@handijitcom/data";
import {
  flagClause,
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { said } from "../goods";
import { IN, refuse, stepsOnly } from "../kit";
import { STANDS } from "../production/events";
import type { JobRow, OperationEvents } from "../production/events";
import type { Production } from "../production/orders";
import { MFG_TABLE } from "../schema";
import type { MfgWorld } from "../world";

const inJob = z.object({ job: IN.id });
const dispatchNo = z.string().trim().max(40);
const count = z.number().int().min(0, "Adet eksi olamaz.").max(1e13).default(0);

/** What came back of a job (`t`), by the event it was written as. */
const cameBack = (event: "good" | "scrap"): string =>
  `(SELECT IFNULL(SUM(g.qty), 0) FROM mfg_operation_log g
    WHERE g.outsource_id = t.id AND g.event = '${event}' AND ${STANDS})`;

type OutsourcingParts = {
  readonly events: OperationEvents;
  readonly production: Production;
};

/** `outsourcing`: the operations firms do, what went to them and what came back. */
const outsourcingModule = (
  world: MfgWorld,
  { events, production }: OutsourcingParts
): OperationTable => {
  const { accountOf, clock, data, headOf, nextCode, operations, read, store } =
    world;
  const jobs = store<JobRow>("outsource");
  const isLate = (): string =>
    `IFNULL(t.expected_on < '${clock.today()}' AND t.status IN ('sent', 'partly_returned'), 0)`;
  const view = tableView(data, {
    table: MFG_TABLE.outsource,
    select:
      () => `t.code, a.contact_id AS vendor, c.name AS vendor_name, w.code AS order_code, o.name AS operation_name,
      p.name AS product_name, u.symbol AS unit, w.id AS "order", t.sent_qty, ${cameBack("good")} AS good_qty, ${cameBack("scrap")} AS scrap_qty,
      t.sent_on, t.expected_on, t.returned_on, t.unit_price,
      NULLIF(CAST(ROUND(t.unit_price * t.sent_qty / 10000.0) AS INTEGER), 0) AS amount, NULLIF(t.dispatch_no, '') AS dispatch_no,
      NULLIF(t.note, '') AS note, t.status, ${isLate()} AS is_late`,
    joins: `JOIN party_account a ON a.id = t.vendor_id JOIN party_contact c ON c.id = a.contact_id
      JOIN mfg_wo_operation o ON o.id = t.operation_id JOIN mfg_work_order w ON w.id = o.work_order_id
      JOIN product_product p ON p.id = w.product_id JOIN product_unit u ON u.id = p.base_unit_id`,
    booleans: ["is_late"],
    search: "(t.search || ' ' || c.search || ' ' || w.search)",
    name: "t.code",
    keys: { code: "code_key" },
    sorts: { code: "t.code", expected_on: "t.expected_on" },
    filters: {
      status: "t.status",
      late: (value) => flagClause(isLate(), value),
    },
  });
  const job = (id: string): JobRow =>
    jobs.get(id) ?? refuse("NOT_FOUND", "Fason iş bulunamadı.");
  /** The same; one that was cancelled is refused. */
  const liveJob = (id: string): JobRow => {
    const row = job(id);
    if (row.status === "cancelled")
      refuse("WRONG_STATUS", `${row.code} iptal edilmiş.`);
    return row;
  };

  return {
    ...world.record(
      OUTSOURCE_JOB as never,
      stepsOnly(
        view,
        "Fason iş, Fasona gönder ile yazılır; yanlışsa iptal edilir."
      )
    ),
    ...operationTable(operations, "outsourcing", {
      "outsourcing.send": operation({
        input: z.object({
          operation: IN.id,
          contact: IN.id,
          quantity: IN.quantity,
          sentOn: IN.day,
          expectedOn: IN.day.nullable().default(null),
          /** Kuruş for one, without VAT. */
          unitPrice: IN.price.nullable().default(null),
          dispatchNo: dispatchNo.default(""),
          note: IN.note,
        }),
        write: true,
        run: (input) => {
          const step = production.operation(input.operation);
          const order = production.openOrder(step.work_order_id);
          if (input.sentOn > clock.today())
            refuse("INVALID", "Gönderim ileri bir güne yazılmaz.", {
              field: "sentOn",
            });
          if (input.expectedOn !== null && input.expectedOn < input.sentOn)
            refuse("INVALID", "Beklenen tarih gönderimden önce olamaz.", {
              field: "expectedOn",
            });
          const { handed, reported } = events.limitOf(step);
          const away = jobs
            .list({
              where:
                "operation_id = ? AND status IN ('sent', 'partly_returned')",
              params: [step.id],
            })
            .reduce(
              (sum, { id, sent_qty: sent }) =>
                sum + sent - events.backOf(id).back,
              0
            );
          const there = Math.max(0, handed - reported - away);
          if (input.quantity > there)
            refuse(
              "INVALID",
              `${step.name} için gönderilebilecek ${said(there, headOf(order.product_id))} var.`,
              { field: "quantity", details: { there } }
            );
          const code = nextCode("outsource", "FS");
          const { id } = jobs.insert({
            code,
            code_key: uniqueKey(code),
            operation_id: step.id,
            vendor_id: accountOf(input.contact),
            sent_qty: input.quantity,
            sent_on: input.sentOn,
            expected_on: input.expectedOn,
            unit_price: input.unitPrice,
            dispatch_no: input.dispatchNo,
            note: input.note,
          });
          production.refresh(order.id);
          world.outputs.render({ output: OUTPUT.outsourceSlip, record: id });
          return view.get(id);
        },
      }),
      "outsourcing.return": operation({
        input: inJob.extend({
          good: count,
          scrap: count,
          /** Why the scrap is scrap. */
          reason: IN.id.nullable().default(null),
          justification: IN.note,
          on: IN.day,
        }),
        write: true,
        run: ({ good, job: id, justification, on, reason, scrap }) => {
          const row = liveJob(id);
          const today = clock.today();
          if (good + scrap === 0)
            refuse("INVALID", "Dönen adedi yazın.", { field: "good" });
          if (on < row.sent_on || on > today)
            refuse(
              "INVALID",
              "Dönüş, gönderimden önceye ya da ileri bir güne yazılmaz.",
              { field: "on" }
            );
          const still = row.sent_qty - events.backOf(id).back;
          if (good + scrap > still) {
            const { work_order_id: order } = production.operation(
              row.operation_id
            );
            const head = headOf(production.order(order).product_id);
            refuse(
              "INVALID",
              `${row.code}: firmada ${said(still, head)} kaldı, ${said(good + scrap, head)} yazdınız.`,
              { field: "good", details: { still } }
            );
          }
          const at =
            on === today ? clock.now() : clock.at(on, "12:00", clock.now);
          const line = {
            operation: row.operation_id,
            justification,
            at,
            source: "outsource" as const,
            outsource: id,
          };
          if (good > 0)
            events.write({ ...line, event: "good", quantity: good });
          if (scrap > 0)
            events.write({ ...line, event: "scrap", quantity: scrap, reason });
          return view.get(id);
        },
      }),
      "outsourcing.detail": operation({
        input: inJob,
        run: ({ job: id }) => {
          const row = job(id);
          const { work_order_id: order } = production.operation(
            row.operation_id
          );
          return {
            operation: row.operation_id,
            order,
            left:
              row.status === "cancelled"
                ? 0
                : row.sent_qty - events.backOf(id).back,
            returns: read
              .all<{ readonly isReversed: number }>(
                `SELECT g.id, g.event, g.qty AS quantity, g.at, n.name AS reason, g.justification,
                    NOT (${STANDS}) AS isReversed
                  FROM mfg_operation_log g LEFT JOIN mfg_reason n ON n.id = g.reason_id
                  WHERE g.outsource_id = ? AND g.reverses_id IS NULL ORDER BY g.at DESC, g.id DESC`,
                id
              )
              .map((line) => ({ ...line, isReversed: line.isReversed === 1 })),
          };
        },
      }),
      "outsourcing.setDispatchNo": operation({
        input: inJob.extend({ dispatchNo }),
        undo: "İrsaliye no",
        run: ({ dispatchNo: number, job: id }) => {
          jobs.update(id, liveJob(id).version, { dispatch_no: number });
          return view.get(id);
        },
      }),
      "outsourcing.cancel": operation({
        input: inJob,
        write: true,
        run: ({ job: id }) => {
          const row = liveJob(id);
          if (row.status !== "sent")
            refuse(
              "WRONG_STATUS",
              `${row.code} işinden dönüş yazılmış. Önce dönüşü geri alın.`
            );
          jobs.update(id, row.version, { status: "cancelled" });
          production.refresh(
            production.operation(row.operation_id).work_order_id
          );
          return view.get(id);
        },
      }),
    }),
  };
};

export { outsourcingModule };
