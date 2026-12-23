import { addDays } from "@handijitcom/date";
import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

type Call = Parameters<SampleScript>[0];
type Context = Parameters<SampleScript>[1];
type Values = Readonly<Record<string, unknown>>;
type SampleRow = { readonly id: string; readonly version: number } & Values;

/** One unit in `Qty4`, one lira in `Price4`. */
const UNIT = 10_000;

/** An operation's day at its station; what has no start is being done at this moment. */
type Work = {
  readonly seq: number;
  readonly by: string;
  readonly good: number;
  readonly scrap?: readonly [quantity: number, reason: string];
  /** The hour it began and how long it took, in minutes. */
  readonly from?: string;
  readonly minutes?: number;
  readonly stop?: readonly [minutes: number, reason: string];
  /** Whether the station goes on with it. */
  readonly isLeft?: boolean;
};

type Detail = {
  readonly materials: readonly {
    readonly material: string;
    readonly product: string;
    readonly required: number;
  }[];
  readonly operations: readonly { readonly id: string }[];
};

type SampleTools = {
  readonly call: Call;
  readonly day: (offset: number) => string;
  /** A moment of a day of the company, as an instant. */
  readonly at: (offset: number, time: string) => string;
  readonly add: (channel: string, values: Values) => SampleRow;
  /** Remembers what is done that many days from today, at a time of that day. */
  readonly plan: (offset: number, time: string, work: () => void) => void;
  /** Does what was remembered, the oldest first: the numbers go by the days. */
  readonly run: () => void;
  /** Puts a lot on the shelf the later steps take from. */
  readonly shelve: (product: string, lot: string, quantity: number) => void;
  /** Takes a quantity off the shelf, the oldest lot first. */
  readonly take: (
    product: string,
    quantity: number
  ) => readonly { readonly lot: string | null; readonly quantity: number }[];
  readonly detail: (order: string) => Detail;
  /** Draws every material of an order. */
  readonly issue: (order: string) => void;
  readonly work: (order: string, offset: number, done: Work) => void;
  /** Puts what an order made into its warehouse. */
  readonly receive: (
    order: string,
    product: string,
    quantity: number
  ) => string;
};

/** The ways the workshop's past is written: through the operations, each at its own day. */
const sampleTools = (call: Call, { on, today }: Context): SampleTools => {
  const steps: { day: number; time: string; work: () => void }[] = [];
  const shelf = new Map<string, { lot: string; left: number }[]>();
  const day = (offset: number): string => addDays(today, offset);
  // Türkiye keeps one offset all year.
  const at = (offset: number, time: string): string =>
    new Date(`${day(offset)}T${time}:00+03:00`).toISOString();
  const detail = (order: string): Detail =>
    call<Detail>("workorders.detail", { order });
  const shelve = (product: string, lot: string, quantity: number): void => {
    shelf.set(product, [
      ...(shelf.get(product) ?? []),
      { lot, left: quantity },
    ]);
  };
  const take: SampleTools["take"] = (product, quantity) => {
    const lots = shelf.get(product);
    // Screws and boxes keep no lots.
    if (lots === undefined) return [{ lot: null, quantity }];
    let still = quantity;
    return lots.flatMap((each) => {
      const taken = Math.min(each.left, still);
      each.left -= taken;
      still -= taken;
      return taken === 0 ? [] : [{ lot: each.lot, quantity: taken }];
    });
  };
  return {
    call,
    day,
    at,
    detail,
    shelve,
    take,
    add: (channel, values) =>
      call<{ row: SampleRow }>(`${channel}:save`, values).row,
    plan: (offset, time, work) => {
      steps.push({ day: offset, time, work });
    },
    run: () => {
      const inOrder = steps.toSorted(
        (left, right) =>
          left.day - right.day || left.time.localeCompare(right.time)
      );
      for (const { day: offset, time, work } of inOrder)
        // Without a time today's are done by now, however early the sample is loaded.
        on(day(offset), work, offset === 0 ? undefined : time);
    },
    issue: (order) => {
      call("workorders.issue", {
        order,
        lines: detail(order).materials.flatMap(
          ({ material, product, required }) =>
            take(product, required).map((line) => ({ material, ...line }))
        ),
      });
    },
    work: (
      order,
      offset,
      {
        by,
        from,
        good,
        isLeft = false,
        minutes = 0,
        scrap: [spoilt, why] = [0, ""],
        seq,
        stop,
      }
    ) => {
      const operation = detail(order).operations[seq - 1]?.id;
      const began = from === undefined ? null : Date.parse(at(offset, from));
      const write = (
        past: number,
        event: string,
        values: Values = {}
      ): void => {
        call("shopfloor.event", {
          operation,
          event,
          employee: by,
          ...values,
          ...(began === null
            ? {}
            : { at: new Date(began + past * 60_000).toISOString() }),
        });
      };
      write(0, "start");
      if (stop !== undefined) {
        write(30, "down_start", { reason: stop[1] });
        write(30 + stop[0], "down_end");
      }
      write(minutes, "good", { quantity: good * UNIT });
      if (spoilt > 0)
        write(minutes, "scrap", { quantity: spoilt * UNIT, reason: why });
      if (!isLeft) write(minutes, "finish");
    },
    receive: (order, product, quantity) => {
      const { lot } = call<{ lot: string }>("workorders.receiveOutput", {
        order,
        quantity: quantity * UNIT,
      });
      shelve(product, lot, quantity * UNIT);
      return lot;
    },
  };
};

export type { SampleRow, SampleTools, Values, Work };
export { sampleTools, UNIT };
