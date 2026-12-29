// A record's summary says what there is to say, in words: a rank of nought is none.
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, show } from "../support/program";
import { tableShop } from "../support/shop";

it("says the rank of an order only when it has one", async () => {
  const { order, shop } = tableShop();
  const { code: plain } = order(1) as { code?: string };
  const { code: ranked } = order(1, { priority: 3 }) as { code?: string };
  show(shop);
  for (const [code, said] of [
    [plain, null],
    [ranked, "Öncelikli (3, en çok 9)"],
  ] as const) {
    await press("link", "Üretim emirleri");
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(`^${String(code)}`),
      })
    );
    await screen.findByRole("heading", { name: new RegExp(String(code)) });
    if (said === null) expect(screen.queryByText("Öncelik")).toBeNull();
    else expect(await screen.findByText(said)).toBeDefined();
  }
});
