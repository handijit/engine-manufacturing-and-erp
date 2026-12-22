import type { DataContext } from "@handijitcom/data/sqlite";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import type { EngineContext } from "@handijitcom/engine-kit/sqlite";

import { createCardMove, moveReferences, referencesTo } from "./merge";
import type { CardMovers } from "./merge";
import { MFG_TABLES } from "./schema";

/** The engine's own columns that name a contact or an account, by the record's type. */
const REFERENCES = {
  "party.contact": referencesTo(MFG_TABLES, "party_contact"),
  "party.account": referencesTo(MFG_TABLES, "party_account"),
} as const;

/**
 * The cards and accounts (ORTAK section 17). A merge of two cards moves every row that names the
 * one that goes, through the faces of the packages in the chain (`movers`): one that is missing
 * fails `__tests__/sqlite/merge.test.ts`.
 */
const createParty = (
  data: DataContext,
  { emit }: EngineContext["events"],
  movers: () => CardMovers
): PartyStore => {
  const moveCard = createCardMove(movers);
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
