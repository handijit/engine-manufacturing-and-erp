import { uniqueKey } from "@handijitcom/data";
import {
  labelOf,
  OPERATION_EVENT_OPTIONS,
  SCAN_COMMANDS,
  SCAN_PREFIX,
} from "@handijitcom/engine-manufacturing-and-erp";
import { z } from "zod";

import { refuse } from "../kit";
import { ONE } from "../recipes";
import type { MfgWorld } from "../world";
import type { OperationEvents } from "./events";

const MAX_DIGITS = 7;

/** What has been read so far of one record; the page keeps it between two readings. */
const scanState = z.object({
  operation: z.string().nullable().default(null),
  /** "Kesim · UE-0042", for the notice. */
  title: z.string().default(""),
  employee: z.string().nullable().default(null),
  command: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
  digits: z.string().default(""),
});
type ScanState = z.output<typeof scanState>;
const EMPTY: ScanState = {
  operation: null,
  title: "",
  employee: null,
  command: null,
  reason: null,
  digits: "",
};

type Expects = "operation" | "command" | "reason" | "number";
type ScanAnswer = {
  readonly state: ScanState;
  readonly expects: Expects;
  readonly message: string;
  /** The event the reading completed; null while more is to be read. */
  readonly written: string | null;
};
type Command = keyof typeof SCAN_COMMANDS;

const COUNTING: ReadonlySet<string> = new Set<Command>(["SAGLAM", "FIRE"]);
const EXPLAINED: ReadonlySet<string> = new Set<Command>(["FIRE", "DURUS"]);

const expectsOf = ({ command, operation, reason }: ScanState): Expects => {
  if (operation === null) return "operation";
  if (command === null) return "command";
  return EXPLAINED.has(command) && reason === null ? "reason" : "number";
};
const ASK: Readonly<Record<Expects, string>> = {
  operation: "Önce föydeki operasyon barkodunu okutun.",
  command: "Sırada komut kartı var: Başlat, Sağlam, Fire, Duruş ya da Bitir.",
  reason: "Sırada neden kartı var.",
  number: "Sırada adet var: rakamları, sonra Onay kartını okutun.",
};

/**
 * Reads the workshop's cards in their order: operation, (person), command, then the reason and the
 * number it needs, and Onay. A code read out of order is refused with what is expected, and
 * nothing is written.
 */
const createScanReader = (
  { read }: Pick<MfgWorld, "read">,
  { events }: { readonly events: OperationEvents }
): ((code: string, state: ScanState) => ScanAnswer) => {
  const outOfOrder = (state: ScanState): never =>
    refuse("WRONG_STATUS", ASK[expectsOf(state)], {
      details: { reason: "scanOrder", expects: expectsOf(state) },
    });
  const asking = (state: ScanState, message?: string): ScanAnswer => ({
    state,
    expects: expectsOf(state),
    message: message ?? ASK[expectsOf(state)],
    written: null,
  });
  const write = (state: ScanState, quantity: number | null): ScanAnswer => {
    const { event } = SCAN_COMMANDS[state.command as Command];
    const written = events.write({
      operation: state.operation as string,
      event: event as Exclude<typeof event, null>,
      quantity,
      reason: state.reason,
      employee: state.employee,
      source: "scan",
    });
    const what = labelOf(OPERATION_EVENT_OPTIONS, event as string);
    return {
      state: { ...state, command: null, reason: null, digits: "" },
      expects: "command",
      message: `${what}${quantity === null ? "" : ` ${(quantity / ONE).toLocaleString("tr-TR")}`} · ${state.title}`,
      written,
    };
  };

  const readOperation = (rest: string, state: ScanState): ScanAnswer => {
    if (state.command !== null) outOfOrder(state);
    const cut = rest.lastIndexOf("-");
    const row = read.one<{ id: string; title: string }>(
      `SELECT o.id, o.name || ' · ' || t.code AS title FROM mfg_wo_operation o
        JOIN mfg_work_order t ON t.id = o.work_order_id AND t.deleted_at IS NULL
        WHERE t.code_key = ? AND o.seq = ? AND o.deleted_at IS NULL`,
      uniqueKey(rest.slice(0, Math.max(cut, 0))),
      Number(rest.slice(cut + 1)) || 0
    );
    if (row === undefined)
      return refuse("NOT_FOUND", "Bu föyün operasyonu bulunamadı.");
    const next = {
      ...EMPTY,
      operation: row.id,
      title: row.title,
      employee: state.employee,
    };
    return asking(next, `${row.title}. ${ASK.command}`);
  };
  const readEmployee = (code: string, rest: string, state: ScanState) => {
    if (expectsOf(state) !== "command") outOfOrder(state);
    const row = read.one<{ id: string; name: string }>(
      `SELECT s.id, c.name FROM employee_staff s JOIN party_contact c ON c.id = s.contact_id
        WHERE upper(s.code) IN (?, ?) AND s.deleted_at IS NULL`,
      code,
      rest
    );
    if (row === undefined)
      return refuse("NOT_FOUND", "Bu personel kartı tanınmadı.");
    return asking(
      { ...state, employee: row.id },
      `${row.name}. ${ASK.command}`
    );
  };
  const readCommand = (rest: string, state: ScanState): ScanAnswer => {
    if (rest === "IPTAL")
      return state.command === null
        ? asking(EMPTY, "Okutma bırakıldı.")
        : asking(
            { ...state, command: null, reason: null, digits: "" },
            `Komuttan vazgeçildi. ${ASK.command}`
          );
    if (expectsOf(state) !== "command") outOfOrder(state);
    if (!Object.hasOwn(SCAN_COMMANDS, rest))
      refuse("NOT_FOUND", "Bu komut kartı tanınmadı.");
    const next = { ...state, command: rest };
    return COUNTING.has(rest) || EXPLAINED.has(rest)
      ? asking(next)
      : write(next, null);
  };
  const readReason = (code: string, rest: string, state: ScanState) => {
    if (expectsOf(state) !== "reason") outOfOrder(state);
    const row = read.one<{ id: string; name: string }>(
      `SELECT id, name FROM mfg_reason WHERE code_key IN (?, ?) AND kind = ? AND deleted_at IS NULL`,
      uniqueKey(code),
      uniqueKey(rest),
      state.command === "FIRE" ? "scrap" : "downtime"
    );
    if (row === undefined)
      return refuse(
        "NOT_FOUND",
        state.command === "FIRE"
          ? "Bu kart bir fire nedeni değil."
          : "Bu kart bir duruş nedeni değil."
      );
    const next = { ...state, reason: row.id };
    return COUNTING.has(state.command as string)
      ? asking(next, `${row.name}. ${ASK.number}`)
      : write(next, null);
  };
  const readNumber = (rest: string, state: ScanState): ScanAnswer => {
    if (expectsOf(state) !== "number") outOfOrder(state);
    const { digits } = state;
    if (rest === "ONAY")
      return Number(digits) > 0
        ? write(state, Number(digits) * ONE)
        : refuse("INVALID", ASK.number);
    if (rest === "SIL")
      return asking({ ...state, digits: digits.slice(0, -1) });
    if (!/^\d$/u.test(rest) || digits.length === MAX_DIGITS)
      refuse("INVALID", "Bu sayı kartı okunmadı.");
    const next = `${digits}${rest}`;
    return asking({ ...state, digits: next }, `Adet: ${next}`);
  };

  return (raw, state) => {
    // A reader set to another keyboard writes the dash as a star.
    const code = raw.trim().toUpperCase().replaceAll("*", "-");
    const cut = code.indexOf("-");
    const rest = code.slice(cut + 1);
    switch (code.slice(0, Math.max(cut, 0))) {
      case SCAN_PREFIX.operation:
        return readOperation(rest, state);
      case SCAN_PREFIX.employee:
        return readEmployee(code, rest, state);
      case SCAN_PREFIX.command:
        return readCommand(rest, state);
      case SCAN_PREFIX.reason:
        return readReason(code, rest, state);
      case SCAN_PREFIX.number:
        return readNumber(rest, state);
      default:
        return refuse("NOT_FOUND", "Bu kod bir atölye kartı değil.");
    }
  };
};

export type { ScanAnswer, ScanState };
export { createScanReader, scanState };
