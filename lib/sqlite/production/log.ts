import type { OperationEvent } from "@handijitcom/engine-manufacturing-and-erp";

/** A live line of an operation's ledger: neither a reversal nor reversed. */
type LogLine = {
  readonly event: OperationEvent;
  readonly at: string;
  /** `Qty4`: only good and scrap have one. */
  readonly qty: number | null;
  readonly source: "scan" | "screen" | "outsource";
};

/** What an operation's ledger comes to. */
type LogTotals = {
  /** Null while nobody has started it here. */
  readonly state: "running" | "paused" | "down" | "done" | null;
  readonly good: number;
  readonly scrap: number;
  readonly runMinutes: number;
  readonly downMinutes: number;
};

type State = LogTotals["state"];
type Clocked = Exclude<OperationEvent, "good" | "scrap">;

/** The states each event may come in, and the one it leads to. */
const STEPS: Readonly<
  Record<Clocked, { readonly from: readonly State[]; readonly to: State }>
> = {
  start: { from: [null, "done"], to: "running" },
  pause: { from: ["running"], to: "paused" },
  resume: { from: ["paused"], to: "running" },
  down_start: { from: ["running"], to: "down" },
  down_end: { from: ["down"], to: "running" },
  finish: { from: ["running", "paused", "down"], to: "done" },
};

/** Why an event cannot stand where it was put. */
const REFUSALS: Readonly<Record<string, string>> = {
  "start:running": "Operasyon zaten çalışıyor.",
  "start:paused": "Operasyon duraklatıldı; Devam'la sürdürün.",
  "start:down": "Operasyon duruşta; önce duruşu bitirin.",
  "pause:paused": "Operasyon zaten duraklatıldı.",
  "resume:running": "Operasyon zaten çalışıyor.",
  "down_start:down": "Operasyon zaten duruşta.",
  "down_end:running": "Operasyon duruşta değil.",
  "down_end:paused": "Operasyon duruşta değil.",
};
const IN_STATE: Readonly<Record<string, string>> = {
  null: "Operasyon henüz başlamadı; önce Başlat.",
  paused: "Operasyon duraklatıldı; önce Devam.",
  down: "Operasyon duruşta; önce duruşu bitirin.",
  done: "Operasyon bitti; sürdürmek için yeniden Başlat.",
};
const refusalOf = (event: OperationEvent, state: State): string =>
  REFUSALS[`${event}:${String(state)}`] ?? (IN_STATE[String(state)] as string);

const MINUTE = 60_000;
const minutes = (milliseconds: number): number =>
  Math.round(milliseconds / MINUTE);

/**
 * Reads an operation's ledger in its order in time: its quantities, the minutes it ran and stood,
 * and where it is now. A line that cannot stand where it is stops the reading with its sentence;
 * the one who writes or reverses then writes nothing.
 */
const readLog = (
  lines: readonly LogLine[]
):
  | { readonly totals: LogTotals; readonly problem?: undefined }
  | { readonly problem: string; readonly totals?: undefined } => {
  let state: State = null;
  let since = 0;
  let run = 0;
  let down = 0;
  let good = 0;
  let scrap = 0;
  for (const { at, event, qty, source } of lines) {
    if (event === "good" || event === "scrap") {
      // What a firm sent back is counted whatever happens here.
      if (source !== "outsource" && (state === null || state === "done"))
        return { problem: refusalOf(event, state) };
      if (event === "good") good += qty as number;
      else scrap += qty as number;
      continue;
    }
    const { from, to } = STEPS[event];
    if (!from.includes(state)) return { problem: refusalOf(event, state) };
    const moment = Date.parse(at);
    if (state === "running") run += moment - since;
    if (state === "down") down += moment - since;
    since = moment;
    state = to;
  }
  return {
    totals: {
      state,
      good,
      scrap,
      runMinutes: minutes(run),
      downMinutes: minutes(down),
    },
  };
};

export type { LogLine, LogTotals };
export { readLog };
