// A firm and a colleague are found by their phone, however it is typed.
import { describe, expect, it } from "vitest";

import { openShop } from "../support/shop";

describe("a phone in the search", () => {
  it.each([
    ["party.contact", { kind: "supplier" }],
    ["party.contact", { kind: "customer" }],
    ["staff.employee", {}],
  ] as const)("finds the card of %s %o", (channel, values) => {
    const shop = openShop();
    shop.save(channel, {
      ...values,
      name: "Ayşe Kara",
      phone: "0532 555 12 34",
    });
    shop.save(channel, { ...values, name: "Can Ak", phone: "0532 555 12 35" });
    for (const search of [
      "0532 555 12 34",
      "05325551234",
      "+90 532 555 12 34",
      "1234",
    ])
      expect(shop.rows(channel, { search }).map(({ name }) => name)).toEqual([
        "Ayşe Kara",
      ]);
  });
});
