// A list asks a few questions of its own for each row it shows ("what it was for", "its last job"):
// each is answered by an index. A condition that leaves out what the index is made for (`deleted_at
// IS NULL`) would read a whole table for every row.
import { ALL_RECORDS } from "@handijitcom/engine-manufacturing-and-erp";
import { WORKSHOP_SAMPLE } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { expect, it, vi } from "vitest";

import { openShop } from "../support/shop";

type Step = {
  readonly id: number;
  readonly parent: number;
  readonly detail: string;
};

/** What is read whole for each row of the query around it. */
const readForEachRow = (plan: readonly Step[]): readonly string[] => {
  const byId = new Map(plan.map((step) => [step.id, step]));
  const isAskedOfRow = ({ parent }: Step): boolean => {
    const around = byId.get(parent);
    return (
      around !== undefined &&
      (around.detail.startsWith("CORRELATED") || isAskedOfRow(around))
    );
  };
  return plan
    .filter(isAskedOfRow)
    .map(({ detail }) => detail)
    .filter(
      (detail) =>
        (/^SCAN (?!CONSTANT|\(subquery)|AUTOMATIC/u.test(detail) ||
          // Nothing but a kind or a state is a good part of the table: a scan by another name.
          /\((?:(?:\w+_)?(?:type|kind|status|state)=\?(?: AND )?)+\)$/u.test(
            detail
          )) &&
        !detail.includes("VIRTUAL TABLE")
    );
};

it("answers what a list asks for each of its rows by an index", () => {
  const world = openShop({ sector: { sample: WORKSHOP_SAMPLE } });
  const { db } = world.engine.data;
  const asked = new Set<string>();
  const { prepare } = db;
  const watch = vi.spyOn(db, "prepare").mockImplementation((sql) => {
    if (/^\s*(?:SELECT|WITH)\b/u.test(sql)) asked.add(sql);
    return prepare.call(db, sql);
  });
  world.call("sample.load");
  for (const { channel, fields } of ALL_RECORDS)
    if (channel !== undefined)
      for (const search of Object.values(fields).some(
        (field) => "search" in field && field.search === true
      )
        ? ["", "demir 1"]
        : [""])
        world.call(`${channel}:list`, { search, limit: 50 });
  for (const channel of ["dashboard.today", "dashboard.bar"])
    world.call(channel);
  watch.mockRestore();
  const plans = [...asked].map((sql) => ({
    sql,
    plan: db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Step[],
  }));
  expect(
    plans.filter(({ plan }) =>
      plan.some(({ detail }) => detail.startsWith("CORRELATED"))
    ).length
  ).toBeGreaterThan(3);
  expect(
    plans.flatMap(({ plan, sql }) => {
      const whole = readForEachRow(plan);
      return whole.length === 0 ? [] : [{ sql, whole }];
    })
  ).toEqual([]);
});
