import type { DataContext } from "@handijitcom/data/sqlite";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import type { EngineContext } from "@handijitcom/engine-kit/sqlite";

import { createCardMove, moveReferences, referencesTo } from "./merge";
import { MFG_TABLES } from "./schema";

/** The engine's own columns that name a contact or an account, by the record's type. */
const REFERENCES = {
  "party.contact": referencesTo(MFG_TABLES, "party_contact"),
  "party.account": referencesTo(MFG_TABLES, "party_account"),
} as const;

/**
 * The cards and accounts (ORTAK section 17). A merge of two cards moves every row that names
 * the one that goes: each package a module adds is written into `subjects` (its `moveSubject`)
 * and, if it keeps money by account, into `accounts` (its `movePartyAccount`), with its tables
 * in `chain.ts`. `__tests__/sqlite/merge.test.ts` fails until it is.
 */
const createParty = (
  data: DataContext,
  { emit }: EngineContext["events"]
): PartyStore => {
  const moveCard = createCardMove(() => ({ subjects: [], accounts: [] }));
  const mover =
    (type: keyof typeof REFERENCES) =>
    (from: string, to: string): void => {
      moveCard(type, from, to);
      moveReferences(data, REFERENCES[type], from, to);
    };
  return createPartyStore(data, {
    onEvent: emit,
    onContactMerge: mover("party.contact"),
    onAccountMerge: mover("party.account"),
  });
};

export { createParty };
