import { WORK_ORDER_STATUS_OPTIONS } from "@handijitcom/engine-manufacturing-and-erp";
import type { WorkOrderStatus } from "@handijitcom/engine-manufacturing-and-erp";
import { compileWorkflow, WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import type { TransitionRecord } from "@handijitcom/workflow";
import { createWorkflowService } from "@handijitcom/workflow/sqlite";

import { refuse } from "../kit";
import type { MfgWorld, StoredRow } from "../world";

const SUBJECT = "mfg.work_order";
/** The flow's ledger wants a name; a program has no users. */
const PROGRAM_ACTOR = "program";

/** The steps of a work order (engine document 3.1, `mfg_work_order.status`). */
const STEPS = {
  release: { label: "Serbest bırak", from: ["draft"], to: "released" },
  withdraw: { label: "Taslağa al", from: ["released"], to: "draft" },
  start: { label: "Üretime başla", from: ["released"], to: "in_progress" },
  complete: { label: "Tamamla", from: ["in_progress"], to: "completed" },
  resume: { label: "Sürdür", from: ["completed"], to: "in_progress" },
  close: { label: "Kapat", from: ["in_progress", "completed"], to: "closed" },
  reopen: { label: "Yeniden aç", from: ["closed"], to: "in_progress" },
  cancel: {
    label: "İptal et",
    from: ["released", "in_progress"],
    to: "cancelled",
  },
} as const satisfies Readonly<
  Record<
    string,
    {
      readonly label: string;
      readonly from: readonly WorkOrderStatus[];
      readonly to: WorkOrderStatus;
    }
  >
>;
type OrderStep = keyof typeof STEPS;
const EXPLAINED: ReadonlySet<string> = new Set<OrderStep>(["reopen", "cancel"]);
const FINAL: ReadonlySet<string> = new Set<WorkOrderStatus>([
  "closed",
  "cancelled",
]);

const WORK_ORDER_FLOW = compileWorkflow({
  key: SUBJECT,
  subjectType: SUBJECT,
  label: "Üretim emri",
  initial: "draft",
  states: WORK_ORDER_STATUS_OPTIONS.map(({ label, value }) => ({
    key: value,
    label,
    final: FINAL.has(value),
  })),
  transitions: Object.entries(STEPS).map(([key, step]) => ({
    key,
    ...step,
    reason: EXPLAINED.has(key) ? ("required" as const) : ("none" as const),
  })),
});

type OrderFlow = {
  /** Takes an order to its next state; its history keeps the step and why. */
  readonly move: (order: string, step: OrderStep, reason?: string) => void;
  readonly history: (order: string) => readonly TransitionRecord[];
};

/**
 * The states of the work orders and their history. A draft has none yet, so making one can be
 * taken back; its history starts with its release.
 */
const createOrderFlow = (world: MfgWorld): OrderFlow => {
  const { clock, data, read, store } = world;
  const orders = store<StoredRow & { readonly status: WorkOrderStatus }>(
    "work_order"
  );
  const isStarted = (id: string): boolean =>
    read.one(
      `SELECT 1 FROM workflow_transition WHERE subject_type = ? AND subject_id = ? LIMIT 1`,
      SUBJECT,
      id
    ) !== undefined;
  const flow = createWorkflowService(
    { ...data, now: clock.now },
    {
      workflows: [WORK_ORDER_FLOW],
      // Nobody signs in: whoever sits at the program may take every step.
      permissions: { has: Boolean },
      permissionRegistry: WORKFLOW_PERMISSIONS,
      subjects: {
        [SUBJECT]: {
          read: (id) => {
            const { status, version } = orders.require(id);
            return {
              id,
              version,
              state: isStarted(id) ? status : null,
              values: {},
            };
          },
          write: ({ id, state, version }) => {
            orders.update(id, version, { status: state });
          },
        },
      },
    }
  );
  return {
    move: (id, step, reason) => {
      const { from, label } = STEPS[step];
      const { status } = orders.require(id);
      if (!(from as readonly string[]).includes(status))
        refuse(
          "WRONG_STATUS",
          `Emrin durumu bu adıma uygun değil: ${label}. Sayfayı yenileyin.`,
          { details: { status } }
        );
      const subject = { subjectType: SUBJECT, subjectId: id };
      const why = reason === undefined ? {} : { reason };
      if (isStarted(id))
        flow.transition(PROGRAM_ACTOR, {
          ...subject,
          transition: step,
          ...why,
        });
      else flow.start(PROGRAM_ACTOR, { ...subject, state: STEPS[step].to });
    },
    history: (id) =>
      isStarted(id)
        ? flow.history(PROGRAM_ACTOR, { subjectType: SUBJECT, subjectId: id })
        : [],
  };
};

export type { OrderFlow, OrderStep };
export { createOrderFlow };
