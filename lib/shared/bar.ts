import { addDays } from "@handijitcom/date";

import { WORK_ORDER } from "./records/workorders";

/**
 * The figures of the bottom bar: each counts the rows of the list it opens, by that list's own
 * filters. What firms owe or are owed is not among them: the engine keeps no payments.
 */
const BAR_LISTS = Object.freeze({
  open: {
    record: WORK_ORDER,
    filters: { status: ["released", "in_progress"] },
  },
  late: { record: WORK_ORDER, filters: { late: true } },
  short: { record: WORK_ORDER, filters: { short: true } },
} as const);
type BarFigure = keyof typeof BAR_LISTS;

/** How many days ahead Bugün looks for a termin or an expiry date. */
const DAYS_AHEAD = 7;
type Days = { readonly from: string | null; readonly to: string };
/** The days Bugün looks at, up to a week from `today`. */
const comingDays = (today: string, from: string | null = today): Days => ({
  from,
  to: addDays(today, DAYS_AHEAD),
});
/** The orders whose termin comes within a week; with `isLateIn` what is late already too. */
const dueOrders = (
  today: string,
  isLateIn = false
): { readonly due: Days; readonly status: readonly string[] } => ({
  due: comingDays(today, isLateIn ? null : today),
  status: ["draft", "released", "in_progress"],
});

export type { BarFigure };
export { BAR_LISTS, comingDays, dueOrders };
