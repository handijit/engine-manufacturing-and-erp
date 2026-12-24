import type { Contact } from "@handijitcom/domain-party";
import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import type { MfgWorld } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { createTestWorld } from "@handijitcom/engine-manufacturing-and-erp/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import { ONE, openShop } from "../support/shop";

import {
  createCardMove,
  moveReferences,
  referencesTo,
} from "../../lib/sqlite/merge";

type Card = Contact & { readonly account: string };

/** The open file's services. */
const open = (): MfgWorld => {
  let engine: MfgWorld | undefined;
  const world = createTestWorld({
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  onTestFinished(world.close);
  return engine as MfgWorld;
};

/** Columns that never name a card, though their name says a record of any kind. */
const NEVER_A_CARD = {
  "access_scope_assignment.value_id": "no program has users or their scopes",
  "commercialdocument_document.origin_id": "another paper or a nonconformity",
  "commercialdocument_line.origin_id": "a line of another document",
  "manufacturing_operation.work_center_id": "a work centre of the engine",
  "mfg_inspection.source_id": "a receipt, an operation or a work order",
  "mfg_lot_decision.source_id": "a control, a nonconformity or a recall",
  "print_job.source_id": "the printer's history: what was printed then",
  "stock_reservation.source_id": "a work order's own reservation",
  "workflow_transition.subject_id": "a work order",
};

describe("a merge of two cards", () => {
  // Every table of the chain: a package without its face in `party.ts`, or a new column that
  // names a card, fails here. A column that never names one is exempt, with the reason (ORTAK
  // section 17).
  it("moves every column that names a card", () => {
    const { data, party } = open();
    const { checked, problems } = auditPartyMerge({
      data,
      party,
      exempt: NEVER_A_CARD,
    });
    expect(problems).toEqual([]);
    expect(checked.length).toBeGreaterThan(10);
  });

  it("leaves one card with one account", () => {
    const { data, party } = open();
    const [keep, gone] = ["Veli Can", "Veli C."].map((name) => {
      const card = party.contacts.save({ kind: "customer", name });
      return { ...card, account: party.accounts.ensure(card.id).id };
    }) as [Card, Card];
    party.contacts.merge({
      keepId: keep.id,
      mergeId: gone.id,
      mergeVersion: gone.version,
    });
    expect(party.contacts.get(keep.id)?.name).toBe("Veli Can");
    for (const id of [gone.id, gone.account])
      expect(findPartyReferences(data.db, id)).toEqual([]);
  }, 60_000); // grows with the engine: one merge for every column of every package

  it("is asked for on a firm's page: its papers go to the card that stays", () => {
    const shop = openShop();
    const keep = shop.firm("Yıldız Mobilya");
    const gone = shop.firm("Yıldız Mob.");
    const supplier = shop.firm("Levha", "supplier");
    const order = shop.save("orders.order", {
      contact: gone.id,
      date: "2026-12-22",
      due_on: "2027-01-15",
      lines: [{ product: shop.product().id, quantity: ONE }],
    });
    const refused = (merge: string) =>
      shop.refused("party.contact.merge", { keep: keep.id, merge });
    expect(refused(keep.id).fields[0]?.field).toBe("merge");
    expect(refused(supplier.id).message).toMatch(/birleştirilmez/);
    expect(refused(order.id).code).toBe("NOT_FOUND");
    expect(
      shop.call("party.contact.merge", { keep: keep.id, merge: gone.id })
    ).toMatchObject({ id: keep.id, name: "Yıldız Mobilya" });
    expect(shop.get("orders.order", order.id)["contact"]).toBe(keep.id);
    const customers = () =>
      shop.rows("party.contact", { filters: { kind: ["customer"] } });
    expect(customers()).toHaveLength(1);
    const merged = () =>
      shop.call("party.contact.merged", { contact: keep.id });
    expect(merged()).toMatchObject({ id: gone.id, name: "Yıldız Mob." });
    // The day's own work names no firm: it does not stop a merge from being taken back.
    shop.call("costing.standard.recompute");
    expect(
      shop.call("party.contact.unmerge", { merge: gone.id })
    ).toMatchObject({ id: gone.id, name: "Yıldız Mob." });
    expect(merged()).toBeNull();
    expect(customers()).toHaveLength(2);
    expect(shop.get("orders.order", order.id)["contact"]).toBe(gone.id);
  });

  it("calls the ledgers for an account, and every package for both", () => {
    const calls: string[] = [];
    const move = createCardMove(() => ({
      subjects: [
        {
          moveSubject: (type, from, to) => calls.push(`${type} ${from}>${to}`),
        },
      ],
      accounts: [
        { movePartyAccount: (from, to) => calls.push(`${from}>${to}`) },
      ],
    }));
    move("party.contact", "a", "b");
    move("party.account", "c", "d");
    expect(calls).toEqual(["party.contact a>b", "c>d", "party.account c>d"]);
  });

  it("moves the engine's own rows, each in the journal", () => {
    const { data, party } = open();
    const [from, to] = ["Veli C.", "Veli Can"].map(
      (name) => party.contacts.save({ kind: "customer", name }).id
    ) as [string, string];
    data.db.exec(
      "CREATE TABLE mfg_visit (id TEXT PRIMARY KEY, contact_id TEXT, note TEXT)"
    );
    data.db.prepare("INSERT INTO mfg_visit VALUES ('1', ?, '')").run(from);
    const references = referencesTo(
      [
        {
          name: "mfg_visit",
          columns: {
            contact_id: { type: "id", references: "party_contact" },
            note: { type: "text" },
          },
        } as never,
      ],
      "party_contact"
    );
    expect(references).toEqual([{ table: "mfg_visit", column: "contact_id" }]);
    moveReferences(data, references, from, to);
    expect(findPartyReferences(data.db, to)).toContain("mfg_visit.contact_id");
    expect(data.journal.verify().ok).toBe(true);
  });
});
