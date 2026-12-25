// A past day's report is the report of a file that knows nothing of the days after it.
import type { ReportDefinition } from "@handijitcom/report";

/** Reports that ask for a day and still show what is there now, each with why. */
const SHOWS_NOW: Readonly<Record<string, string>> = {
  "orders.progress": "the owner is asked whether the day stays",
  "quality.actions": "the owner is asked whether the day stays",
  "outsourcing.jobs": "the owner is asked whether the day stays",
  "quality.nonconformities": "the period picks by the opening, not a day",
  "trace.recalls": "the period picks by the opening, not a day",
  "equipment.breakdowns": "the period picks by the report, not a day",
  "shopfloor.downtime": "a stop is as long as it lasted, past midnight too",
};
/** Columns that say what became of the row since. */
const SINCE: Readonly<Record<string, readonly string[]>> = {
  // A run is as long as it lasted, past midnight too.
  "shopfloor.staff": ["minutes"],
  // Where the goods went is what the report is asked for.
  "trace.lots": ["customers", "made_lot"],
};
const FIRST_DAY = "2026-01-01";

type Caller = {
  readonly call: <T>(channel: string, input?: unknown) => T;
};
type Readings = Readonly<Record<string, string>>;

/** The reports that ask for a day or a period, and answer for it. */
const datedReports = ({ call }: Caller): readonly ReportDefinition[] =>
  call<{ reports: { id: string }[] }[]>("dashboard.report.list")
    .flatMap(({ reports }) => reports)
    .map(
      ({ id }) =>
        call<{ definition: ReportDefinition }>("dashboard.report.get", { id })
          .definition
    )
    .filter(
      ({ filters = [], id }) =>
        !(id in SHOWS_NOW) &&
        filters.some(({ type }) => type === "date" || type === "dateRange")
    );

/** Every row of every dated report as it reads on `day`, by the report's id. */
const reportsOn = (
  caller: Caller,
  reports: readonly ReportDefinition[],
  day: string
): Readings =>
  Object.fromEntries(
    reports.map(({ filters = [], id }) => {
      const { rows } = caller.call<{ rows: { values: object }[] }>(
        "dashboard.report.page",
        {
          id,
          request: {
            filters: Object.fromEntries(
              filters
                .filter(({ type }) => type === "date" || type === "dateRange")
                .map(({ key, type }): [string, unknown] => [
                  key,
                  type === "date" ? day : { from: FIRST_DAY, to: day },
                ])
            ),
            limit: 500,
            grouping: null,
          },
        }
      );
      const isSince = new Set(SINCE[id]);
      return [
        id,
        rows
          .map(({ values }) =>
            JSON.stringify(
              Object.entries(values).filter(([key]) => !isSince.has(key))
            )
          )
          .sort()
          .join("\n"),
      ];
    })
  );

export { datedReports, reportsOn, SHOWS_NOW, SINCE };
export type { Readings };
