import {
  ProgramRecordDialog,
  ReasonDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { useOnScreen, useShellNavigate } from "@handijitcom/app-kit/react";
import type { Load } from "@handijitcom/app-kit/program-react";
import type { ComponentProps, ReactNode } from "react";
import { useState } from "react";

import { ActionForm } from "./form";
import type { ActionValues } from "./form";
import { sayWarnings, useDefinition, useRun, useWrite } from "./kit";
import type { Row } from "./kit";
import type { Route } from "./routes";
import { useWorkshop } from "./scan";

/** A record of a page with what its own operation tells of it; read again after a card wrote. */
const useRecord = <Detail = undefined,>(
  record: string,
  id: string,
  detailOf?: () => Promise<Detail>
): Load<{ readonly row: Row; readonly detail: Detail }> => {
  const { call } = useEngine();
  const { channel } = useDefinition(record);
  const { round } = useWorkshop();
  return useLoad(async () => {
    const [row, detail] = await Promise.all([
      call<Row>(`${channel as string}:get`, id),
      detailOf?.(),
    ]);
    return { row, detail: detail as Detail };
  }, [channel, id, round]);
};

type Answer = { readonly warnings?: readonly string[] } | null;
type Step = {
  readonly channel: string;
  /** What is said when it is done. */
  readonly done: string;
  /** The write can be taken back from its message. */
  readonly canUndo?: boolean;
  /** The record that comes back with it: "Geri al" opens its page, whose tab went with it. */
  readonly undoneTo?: Route;
  /** Instead of reading the page again: where the answer leads whoever is still on it. */
  readonly then?: (answer: never) => void;
};
type FormStep = Omit<Step, "channel" | "undoneTo"> &
  Omit<ComponentProps<typeof ActionForm>, "onClose" | "onSubmit"> & {
    /** One operation, or which one by what is typed. */
    readonly channel: string | ((values: ActionValues) => string);
    /** The operation's input from the form's values; default the values as they are. */
    readonly input?: (values: ActionValues) => unknown;
  };
type ReasonStep = Step &
  Pick<
    ComponentProps<typeof ReasonDialog>,
    "description" | "isOptional" | "title"
  > & {
    readonly submitLabel: string;
    readonly input: (reason: string) => unknown;
  };

type RecordStep = Omit<
  ComponentProps<typeof ProgramRecordDialog>,
  "onClose" | "onSaved"
> & {
  readonly onSaved?: (row: Row) => void;
};
type Steps = {
  /** The open dialog, for the foot of the page. */
  readonly dialog: ReactNode;
  /** Opens a dialog of the page's own. */
  readonly show: (dialog: ReactNode) => void;
  readonly close: () => void;
  readonly go: (step: Step & { readonly input: unknown }) => Promise<void>;
  readonly because: (step: ReasonStep) => void;
  readonly form: (step: FormStep) => void;
  /** A record's own form: a new one, or `row` changed. */
  readonly record: (step: RecordStep) => void;
};

/** What the actions of a page do: at once, after a reason, or with a form of their own. */
const useSteps = (reload: () => void): Steps => {
  const run = useRun();
  const send = useWrite();
  const isOnScreen = useOnScreen();
  const [dialog, setDialog] = useState<ReactNode>(null);
  const close = (): void => setDialog(null);
  const openFromNotice = useShellNavigate<Route>();
  const onUndone = ({ canUndo = false, undoneTo }: Step) =>
    undoneTo !== undefined
      ? () => openFromNotice(undoneTo)
      : canUndo
        ? reload
        : undefined;
  const finish = ({ then }: Step, answer: unknown): void => {
    sayWarnings((answer as Answer)?.warnings);
    // Whoever opened another page meanwhile is not pulled back.
    if (!isOnScreen()) return;
    if (then === undefined) reload();
    else then(answer as never);
  };
  /** A dialog's write: a refusal is the dialog's to say. */
  const write = async (step: Step, input: unknown): Promise<void> => {
    const answer = await send<unknown>(step.channel, input, {
      done: step.done,
      onUndone: onUndone(step),
    });
    close();
    finish(step, answer);
  };
  return {
    dialog,
    show: setDialog,
    close,
    go: async (step) => {
      const answer = await run<unknown>(step.channel, step.input, {
        done: step.done,
        onUndone: onUndone(step),
      });
      if (answer !== undefined) finish(step, answer);
    },
    because: ({
      description,
      input,
      isOptional = false,
      submitLabel,
      title,
      ...step
    }) =>
      setDialog(
        <ReasonDialog
          title={title}
          {...(description === undefined ? {} : { description })}
          submitLabel={submitLabel}
          isOptional={isOptional}
          onClose={close}
          onSubmit={(reason) => write(step, input(reason))}
        />
      ),
    form: ({
      canUndo = false,
      channel,
      done,
      input = (values) => values,
      then,
      ...form
    }) =>
      setDialog(
        <ActionForm
          {...form}
          onClose={close}
          onSubmit={(values) =>
            write(
              {
                channel:
                  typeof channel === "string" ? channel : channel(values),
                done,
                canUndo,
                ...(then === undefined ? {} : { then }),
              },
              input(values)
            )
          }
        />
      ),
    record: ({ onSaved = reload, ...form }) =>
      setDialog(
        <ProgramRecordDialog
          {...form}
          onClose={close}
          onSaved={(row) => {
            close();
            if (isOnScreen()) onSaved(row as Row);
          }}
        />
      ),
  };
};

export type { Step, Steps };
export { useRecord, useSteps };
