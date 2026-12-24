import { expect, it } from "vitest";

import { handOut, shareOut } from "../lib/react/share-out";

const shelves = [
  { key: "old", of: "flour", most: 4 },
  { key: "new", of: "flour", most: 10 },
  { key: "salt", of: "salt", most: 5 },
];

it("offers what is wanted from the first shelves, less what goes in boxes", () => {
  expect(
    shareOut(shelves, {
      wanted: [
        { of: "flour", quantity: 5 },
        { of: "flour", quantity: 3 },
      ],
      boxed: [{ of: "flour", quantity: 2 }],
      typed: {},
    })
  ).toEqual({ old: 4, new: 2, salt: 0 });
});

it("keeps what was typed and shares only the rest", () => {
  const wanted = [{ of: "flour", quantity: 8 }];
  expect(
    shareOut(shelves, { wanted, boxed: [], typed: { new: 7 } })
  ).toMatchObject({ old: 1, new: 7 });
  expect(
    shareOut(shelves, { wanted, boxed: [], typed: { old: 0, new: 9 } })
  ).toMatchObject({ old: 0, new: 9 });
});

/** Sheet used by the cutting and by the assembly: 100 of one lot, 100 of the next. */
const sheets = ["cut", "mount"].flatMap((of) =>
  ["K-1", "K-2"].map((lot) => ({
    key: `${of}|${lot}`,
    of,
    most: 100,
    stock: lot,
  }))
);
const both = [
  { of: "cut", quantity: 60 },
  { of: "mount", quantity: 60 },
];

it("gives a lot out once when two operations use it", () => {
  const offer = (typed: Readonly<Record<string, number>>) =>
    shareOut(sheets, { wanted: both, boxed: [], typed });
  expect(offer({})).toEqual({
    "cut|K-1": 60,
    "cut|K-2": 0,
    "mount|K-1": 40,
    "mount|K-2": 20,
  });
  // What is typed further down is no longer there for the lines above it.
  expect(offer({ "mount|K-1": 60 })).toEqual({
    "cut|K-1": 40,
    "cut|K-2": 20,
    "mount|K-1": 60,
    "mount|K-2": 0,
  });
});

it("gives the lot in the hand to those that still need it", () => {
  const read = (lot: string, typed: Readonly<Record<string, number>>) =>
    handOut({ lot, there: 100 }, { shelves: sheets, typed, wanted: both });
  const first = read("K-1", {});
  expect(first).toEqual({
    given: ["cut", "mount"],
    typed: { "cut|K-1": 60, "cut|K-2": 0, "mount|K-1": 40, "mount|K-2": 0 },
  });
  expect(read("K-1", first.typed)).toEqual(first);
  const second = read("K-2", first.typed);
  expect(second).toEqual({
    given: ["mount"],
    typed: { "cut|K-1": 60, "cut|K-2": 0, "mount|K-1": 40, "mount|K-2": 20 },
  });
  expect(read("K-3", second.typed)).toEqual({
    given: [],
    typed: second.typed,
  });
});

it("gives goods without a lot past what is recorded", () => {
  expect(
    handOut(
      { lot: null, there: 0 },
      { shelves: [], typed: {}, wanted: [{ of: "screw", quantity: 8 }] }
    )
  ).toEqual({ given: ["screw"], typed: { screw: 8 } });
});
