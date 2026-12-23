import { expect, it } from "vitest";

import { shareOut } from "../lib/react/share-out";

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
