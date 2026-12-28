import {
  labelOf,
  OPERATION_EVENT_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import type { Route } from "./routes";

import type { ActionValues } from "./form";
import { SUBCONTRACTORS } from "./kit";
import type { Status } from "./kit";
import { RowButton } from "./parts";
import type { Steps } from "./steps";
import { today } from "@handijitcom/date";

/** An operation of an order, as its page and the stations' queue show it. */
type Operation = {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly isDown: boolean;
  readonly isOutsource: boolean;
};

const EMPLOYEE_FIELD = {
  kind: "ref",
  record: "employee",
  display: "name",
  table: "employee_staff",
  label: "Çalışan",
  filters: { active: true },
} as const;

/** What came out, sound and spoilt, in one form; the other events are said one by one. */
const MADE = { value: "made", label: "Üretim (sağlam ve fire)" } as const;

/** What may be written of an operation where it stands. */
const eventsOf = ({ isDown, status }: Operation): readonly string[] => {
  if (isDown) return [MADE.value, "down_end", "finish"];
  switch (status) {
    case "running":
      return [MADE.value, "pause", "down_start", "finish"];
    case "paused":
      return [MADE.value, "resume", "finish"];
    default:
      return ["start"];
  }
};
/** What an operation shows: a machine that stands still before the rest. */
const operationState = ({ isDown }: Operation, status: Status): Status =>
  isDown ? { label: "Duruşta", tone: "danger" } : status;

const reasonField = (kind: "downtime" | "scrap", event: string) =>
  ({
    kind: "ref",
    label: kind === "scrap" ? "Fire nedeni" : "Duruş nedeni",
    record: "reason",
    display: "name",
    table: "mfg_reason",
    ...(kind === "scrap"
      ? { help: "Yalnız fire yazılırken gerekir." }
      : { required: true }),
    filters: { kind: [kind] },
    visibleWhen: { field: "event", is: event },
  }) as const;
const madeField = (label: string) =>
  ({
    kind: "number",
    label,
    scale: "qty4",
    min: 1,
    visibleWhen: { field: "event", is: MADE.value },
  }) as const;

/** Opens the form an operation's record is typed in when the cards are not read. */
const writeEvent = (steps: Steps, operation: Operation): void => {
  const events = eventsOf(operation);
  steps.form({
    channel: ({ event }: ActionValues) =>
      event === MADE.value ? "shopfloor.record" : "shopfloor.event",
    title: `${operation.name}: kayıt gir`,
    submitLabel: "Kaydet",
    done: "Üretim kaydı yazıldı.",
    fields: {
      event: {
        kind: "choice",
        label: "Ne oldu",
        required: true,
        options: events.map((value) =>
          value === MADE.value
            ? MADE
            : { value, label: labelOf(OPERATION_EVENT_OPTIONS, value) }
        ),
      },
      good: madeField("Sağlam"),
      scrap: madeField("Fire"),
      scrapReason: reasonField("scrap", MADE.value),
      isFinished: {
        kind: "boolean",
        label: "Bu operasyon bitti",
        visibleWhen: { field: "event", is: MADE.value },
      },
      downReason: reasonField("downtime", "down_start"),
      employee: EMPLOYEE_FIELD,
      justification: {
        kind: "text",
        label: "Fazla adedin nedeni",
        maxLength: 300,
        help: "Yalnız operasyona gelen adetten fazlası yazılırken gerekir.",
        visibleWhen: { field: "event", is: MADE.value },
      },
    },
    initial: { event: events[0], isFinished: false },
    check: ({
      event,
      good,
      scrap,
      scrapReason,
    }): Readonly<Record<string, string>> => {
      if (event !== MADE.value) return {};
      if ((good ?? null) === null && (scrap ?? null) === null)
        return { good: "Sağlam ya da fire miktarını yazın." };
      return (scrap ?? null) !== null && (scrapReason ?? null) === null
        ? { scrapReason: "Fire nedenini seçin." }
        : {};
    },
    input: ({
      downReason,
      employee,
      event,
      good,
      isFinished,
      justification,
      scrap,
      scrapReason,
    }: ActionValues) =>
      event === MADE.value
        ? {
            operation: operation.id,
            good: good ?? null,
            scrap: scrap ?? null,
            reason: scrapReason ?? null,
            employee,
            justification: justification ?? "",
            isFinished: isFinished === true,
          }
        : {
            operation: operation.id,
            event,
            reason: downReason ?? null,
            employee,
          },
  });
};

/** Opens the form an operation is sent to a firm with. */
const sendOut = (
  steps: Steps,
  operation: Operation,
  quantity: number | null,
  onSent: (job: string) => void
): void =>
  steps.form({
    channel: "outsourcing.send",
    title: `${operation.name}: fasona gönder`,
    submitLabel: "Gönder",
    done: "Fasona gönderildi.",
    fields: {
      contact: {
        kind: "ref",
        label: "Fason firması",
        record: "contact",
        display: "name",
        table: "party_contact",
        required: true,
        filters: SUBCONTRACTORS,
      },
      quantity: {
        kind: "number",
        label: "Miktar",
        scale: "qty4",
        required: true,
        min: 1,
      },
      sentOn: { kind: "date", label: "Gönderim", required: true },
      expectedOn: { kind: "date", label: "Beklenen dönüş" },
      unitPrice: {
        kind: "number",
        label: "Birim fiyat (KDV hariç)",
        scale: "kurus",
        min: 0,
      },
      dispatchNo: { kind: "text", label: "İrsaliye no", maxLength: 40 },
      note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    },
    initial: { sentOn: today(), quantity },
    input: (values) => ({
      ...values,
      operation: operation.id,
      dispatchNo: values["dispatchNo"] ?? "",
      note: values["note"] ?? "",
    }),
    then: ({ id }: { readonly id: string }) => onSent(id),
  });

/**
 * What is done with an operation from its row: Başlat at once, anything else in the form. Any
 * operation that waits may be sent to a firm; one of a firm's station only that way.
 */
const OperationButtons = ({
  operation,
  quantity,
  steps,
}: {
  readonly operation: Operation;
  /** How many wait for it. */
  readonly quantity: number | null;
  readonly steps: Steps;
}): ReactElement | null => {
  const { has } = useEngine();
  const navigation = useNavigation<Route>();
  const { id, isOutsource, name, status } = operation;
  // It is written when the firm brings it back.
  if (status === "outsourced") return null;
  if (isOutsource && status === "done") return null;
  const isIdle = eventsOf(operation).length === 1;
  return (
    <>
      {has("outsourcing") && (isOutsource || status === "ready") ? (
        <RowButton
          aria-label={`Fasona gönder: ${name}`}
          onClick={() =>
            sendOut(steps, operation, quantity, (job) =>
              navigation.navigate({ view: "outsource", id: job })
            )
          }
        >
          Fasona gönder
        </RowButton>
      ) : null}
      {isOutsource ? null : isIdle ? (
        <RowButton
          aria-label={`${status === "done" ? "Yeniden başlat" : "Başlat"}: ${name}`}
          onClick={() =>
            steps.go({
              channel: "shopfloor.event",
              input: { operation: id, event: "start" },
              done: `${name} başladı.`,
            })
          }
        >
          {status === "done" ? "Yeniden başlat" : "Başlat"}
        </RowButton>
      ) : (
        <RowButton
          aria-label={`Kayıt gir: ${name}`}
          onClick={() => writeEvent(steps, operation)}
        >
          Kayıt gir
        </RowButton>
      )}
    </>
  );
};

export type { Operation };
export { OperationButtons, operationState };
