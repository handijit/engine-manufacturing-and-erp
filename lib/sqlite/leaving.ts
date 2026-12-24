import {
  DISPOSAL_REASON_OPTIONS,
  labelOf,
  RETURN_REASON_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type {
  DisposalReason,
  Option,
  ReturnReason,
} from "@handijitcom/engine-manufacturing-and-erp";
import type {
  MovementSource,
  ReasonId,
  ReasonScope,
} from "@handijitcom/domain-stock";

import type { Goods } from "./goods";
import { refuse } from "./kit";
import type { LotRules } from "./lots";
import { PAPER_SOURCE } from "./papers";
import type { Papers } from "./papers";
import type { MfgWorld, ProductHead } from "./world";

type ReturnLine = {
  readonly product: string;
  readonly quantity: number;
  readonly lot: string | null;
  readonly warehouse: string | null;
};

/** Goods that leave for good: destroyed, or sent back to who brought them. */
type Leavings = {
  readonly dispose: (input: {
    readonly source: MovementSource;
    readonly head: ProductHead;
    readonly lot: string | null;
    readonly warehouse?: string | null;
    readonly quantity: number;
    readonly reason: DisposalReason;
    readonly note: string;
  }) => readonly string[];
  readonly giveBack: (input: {
    readonly contact: string;
    readonly date: string;
    readonly reason: ReturnReason;
    readonly note: string;
    readonly dispatchNo?: string;
    readonly lines: readonly ReturnLine[];
  }) => {
    readonly id: string;
    readonly number: string | null;
    readonly warnings: readonly string[];
  };
};

const createLeavings = (
  { documents, headsOf, stock }: MfgWorld,
  {
    goods,
    lots,
    papers,
  }: {
    readonly goods: Goods;
    readonly lots: LotRules;
    readonly papers: Papers;
  }
): Leavings => {
  /** The reason's row of the stock ledger, made at its first use. */
  const reasonOf = (
    scope: ReasonScope,
    options: readonly Option[],
    value: string
  ): ReasonId => {
    const name = labelOf(options, value);
    return (
      stock.reasons.list(scope).find((reason) => reason.name === name)?.id ??
      stock.reasons.save({ id: null, scope, name })
    );
  };
  return {
    dispose: ({ reason, source, ...line }) => {
      const { movements, warnings } = goods.leave([
        {
          ...line,
          kind: "scrap",
          reason: reasonOf("scrap", DISPOSAL_REASON_OPTIONS, reason),
        },
      ]);
      stock.post(source, movements);
      return warnings;
    },
    giveBack: ({ contact, date, dispatchNo = "", lines: asked, ...input }) => {
      const heads = headsOf(asked.map((line) => line.product));
      const lines = asked.map((line) => {
        const head =
          heads.get(line.product) ?? refuse("NOT_FOUND", "Ürün bulunamadı.");
        return {
          ...line,
          head,
          source: null,
          unitPrice: head.purchasePrice,
          lotNo: line.lot === null ? null : lots.require(line.lot).lotNo,
        };
      });
      const said = labelOf(RETURN_REASON_OPTIONS, input.reason);
      const paper = papers.approve(
        papers.draft("supplier_return", {
          contact,
          date,
          note: input.note === "" ? said : `${said}. ${input.note}`,
          lines: lines.map(papers.line),
        })
      );
      const reason = reasonOf("return", RETURN_REASON_OPTIONS, input.reason);
      const { movements, warnings } = goods.leave(
        lines.map((line, index) => ({
          ...line,
          kind: "purchase_return",
          line: paper.lines[index]?.id as string,
          reason,
        }))
      );
      stock.post(
        { type: PAPER_SOURCE, id: paper.id },
        movements.map((each) => ({ ...each, date }))
      );
      if (dispatchNo !== "")
        documents.recordDispatchNumber(paper.id, dispatchNo);
      papers.issue(paper);
      return { id: paper.id, number: paper.number, warnings };
    },
  };
};

export type { Leavings };
export { createLeavings };
