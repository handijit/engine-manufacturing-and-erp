// A form or a page that waits for its reads stays shut when one of them is refused: the data process answers
// each read the forms and the records' pages wait for, asked as they ask it, whatever has
// become of the record, over the sample's shop.
import { ALL_RECORDS } from "@handijitcom/engine-manufacturing-and-erp";
import { WORKSHOP_SAMPLE } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { expect, test } from "vitest";

import { openShop } from "./support/shop";

/** What a record's page reads beside its row, with the name the record is asked by. */
const PAGES = [
  ["orders.order", "orders.progress", "order"],
  ["orders.shipment", "orders.shipment.detail", "shipment"],
  ["purchasing.order", "purchasing.order.detail", "order"],
  ["stock.receipt", "stock.receipt.detail", "id"],
  ["stock.return", "stock.return.detail", "id"],
  ["stock.lot", "stock.lot.detail", "lot"],
  ["workorders.order", "workorders.detail", "order"],
  ["equipment.equipment", "equipment.detail", "equipment"],
  ["outsourcing.job", "outsourcing.detail", "job"],
  ["quality.inspection", "quality.inspection.detail", "inspection"],
  ["trace.package", "trace.package.detail", "package"],
  ["trace.recall", "trace.recall.detail", "recall"],
  ["party.contact", "party.contact.merged", "contact"],
] as const;

test(
  "the reads the forms and the pages wait for are answered",
  { timeout: 60_000 },
  () => {
    const shop = openShop({ sector: { sample: WORKSHOP_SAMPLE } });
    shop.call("sample.load");
    // The sample cancels a customer's order; a supplier's is cancelled here.
    const { id: toCancel } = shop
      .rows("purchasing.order", { filters: { status: ["waiting"] } })
      .at(0) as { id: string };
    shop.call("purchasing.order.cancel", {
      order: toCancel,
      reason: "Gelmedi",
    });
    const every = (channel: string): readonly { readonly id: string }[] =>
      shop.call<{ rows: { id: string }[] }>(`${channel}:list`, { limit: 200 })
        .rows;
    const reads: [string, unknown][] = [
      [
        "stock.lot:list",
        {
          filters: {
            product: every("catalog.product").map(({ id }) => id),
            state: ["released"],
          },
          sort: { field: "expires_on", direction: "asc" },
          limit: 1_000,
        },
      ],
      ["trace.package:list", { filters: { status: ["closed"] }, limit: 1_000 }],
      ...PAGES.flatMap(([record, channel, key]) =>
        every(record).map(({ id }): [string, unknown] => [
          channel,
          { [key]: id },
        ])
      ),
      ...every("stock.warehouse").map(({ id }): [string, unknown] => [
        "stock.count.sheet",
        { warehouse: id },
      ]),
      // The names of a table's rows, whatever record they point at.
      ...ALL_RECORDS.flatMap(({ channel }) =>
        (channel === undefined ? [] : every(channel))
          .slice(0, 1)
          .map(({ id }): [string, unknown] => [`${String(channel)}:get`, id])
      ),
    ];
    expect(new Set(reads.map(([channel]) => channel)).size).toBeGreaterThan(20);
    const refused = reads.flatMap(([channel, input]) => {
      const answer = shop.answer<{ ok?: boolean } | null>(channel, input);
      return answer?.ok === false ? [{ channel, input, answer }] : [];
    });
    expect(refused).toEqual([]);
    // What was cancelled brings nothing more and never came.
    expect(shop.call("purchasing.order.detail", { order: toCancel })).toEqual([
      expect.objectContaining({ left: 0, received: 0 }),
      expect.objectContaining({ left: 0, received: 0 }),
    ]);
  }
);
