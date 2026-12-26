// A past day's report never changes: what is taken back on a later day stays on its own day and
// is taken off on that one. What is taken back the day it was written never was.

/** The day a line of the stations' ledger was written, or the later one it was written for. */
const writtenOn = (line: string): string =>
  `MAX(report_day(${line}.at), report_day(${line}.created_at))`;

/** A line of the stations' ledger that a report counts: `EVENT_TURN` says whether on or off. */
const countedEvent = (
  line: string
): string => `NOT EXISTS (SELECT 1 FROM mfg_operation_log back
    WHERE back.reverses_id = ${line}.id AND report_day(back.at) <= ${writtenOn(line)})
  AND NOT EXISTS (SELECT 1 FROM mfg_operation_log undone
    WHERE undone.id = ${line}.reverses_id AND report_day(${line}.at) <= ${writtenOn("undone")})`;
/** Of a line (`g`): it adds, or takes off what another added. */
const EVENT_TURN = "CASE WHEN g.reverses_id IS NULL THEN 1 ELSE -1 END";

/** A movement of the stock (`m`) that a report counts, by the same rule; its direction says how. */
const COUNTED_MOVEMENT = `NOT EXISTS (SELECT 1 FROM stock_movement back
    WHERE back.reverses_id = m.id AND back.date <= MAX(m.date, report_day(m.created_at)))
  AND NOT EXISTS (SELECT 1 FROM stock_movement undone
    WHERE undone.id = m.reverses_id AND m.date <= MAX(undone.date, report_day(undone.created_at)))`;

/** A line that sets an operation to work or stops it, and is a report's to count. */
const changes = (line: string): string =>
  `${line}.event NOT IN ('good', 'scrap') AND ${line}.reverses_id IS NULL AND ${countedEvent(line)}`;
/** When the next change after a line came; null while there is none. */
const nextAfter = (
  line: string
): string => `(SELECT MIN(n.at) FROM mfg_operation_log n
  WHERE n.operation_id = ${line}.operation_id AND (n.at, n.id) > (${line}.at, ${line}.id) AND ${changes("n")})`;
/** Whole minutes from one instant to a later one. */
const minutesSql = (from: string, to: string): string =>
  `CAST(ROUND((julianday(${to}) - julianday(${from})) * 1440) AS INTEGER)`;

/** Whether a change (`end`) was all that kept an event (`g`) from going on: none between them stands. */
const allTakenBack = (
  end: string
): string => `NOT EXISTS (SELECT 1 FROM mfg_operation_log s
  WHERE s.operation_id = g.operation_id AND (s.at, s.id) > (g.at, g.id)
    AND (s.at, s.id) <= (${end}.at, ${end}.id) AND ${changes("s")}
    AND NOT EXISTS (SELECT 1 FROM mfg_operation_log q WHERE q.reverses_id = s.id))`;
/** The last taking back of the changes after an event (`g`) up to one (`end`). */
const lastTakenBack = (
  end: string,
  value = "q.at"
): string => `(SELECT MAX(${value}) FROM mfg_operation_log s JOIN mfg_operation_log q ON q.reverses_id = s.id
  WHERE s.operation_id = g.operation_id AND (s.at, s.id) > (g.at, g.id)
    AND (s.at, s.id) <= (${end}.at, ${end}.id) AND ${changes("s")})`;

/**
 * How long what each of these events (`g`) began went on, up to the next change: `minutes`, on the
 * day of `at`. `turn` is 1 on the event's own row. When it is taken back on a later day, its
 * minutes come off there (`turn` -1); when only what ended it is, the time after that end is added
 * on that day (`turn` 0). `within` keeps the period of an instant's column, and stands three times.
 */
const spansOf = (
  events: string,
  within: (at: string) => string = () => "1"
): string => {
  const isBegun = `g.event IN (${events}) AND ${changes("g")}`;
  const own = minutesSql("g.at", nextAfter("g"));
  const added = minutesSql("e.at", nextAfter("e"));
  return `(SELECT g.id, g.operation_id, g.reason_id, g.employee_id, g.at, 1 AS turn, ${own} AS minutes
    FROM mfg_operation_log g WHERE ${isBegun} AND ${within("g.at")}
    UNION ALL SELECT b.id, g.operation_id, g.reason_id, g.employee_id, b.at, -1, -IFNULL(${own}, 0)
      - IFNULL((SELECT SUM(${added}) FROM mfg_operation_log e
        WHERE e.operation_id = g.operation_id AND (e.at, e.id) > (g.at, g.id) AND ${changes("e")}
          AND ${allTakenBack("e")} AND report_day(${lastTakenBack("e")}) < report_day(b.at)), 0)
    FROM mfg_operation_log b JOIN mfg_operation_log g ON g.id = b.reverses_id
    WHERE b.reverses_id IS NOT NULL AND ${within("b.at")} AND ${isBegun}
    UNION ALL SELECT g.id || e.id, g.operation_id, g.reason_id, g.employee_id, b.at, 0, ${added}
    FROM mfg_operation_log b JOIN mfg_operation_log c ON c.id = b.reverses_id
    JOIN mfg_operation_log e ON e.operation_id = c.operation_id AND (e.at, e.id) >= (c.at, c.id)
    JOIN mfg_operation_log g ON g.operation_id = c.operation_id AND (g.at, g.id) < (c.at, c.id)
    WHERE b.reverses_id IS NOT NULL AND ${within("b.at")} AND ${changes("c")} AND ${changes("e")} AND ${isBegun}
      AND ${allTakenBack("e")} AND b.at || b.id = ${lastTakenBack("e", "q.at || q.id")}
      AND ${nextAfter("e")} IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM mfg_operation_log q
        WHERE q.reverses_id = g.id AND report_day(q.at) <= report_day(b.at)))`;
};

export { COUNTED_MOVEMENT, countedEvent, EVENT_TURN, minutesSql, spansOf };
