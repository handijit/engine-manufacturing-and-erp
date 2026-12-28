import type { DocumentChoiceRules } from "@handijitcom/doc-template";
import { OUTPUT } from "@handijitcom/engine-manufacturing-and-erp";

/** A paper of the workshop itself: a note to the customer has no place on it. */
const INSIDE: DocumentChoiceRules = { signs: "on", note: "never" };

/**
 * What the company may switch on each document (ORTAK section 15). A document that is not here, and a
 * choice it leaves out, follow doc-template: the logo, the phone and the note are the company's to
 * choose; the signature boxes, the VAT and the photos always print.
 */
const DOCUMENT_RULES: Readonly<Record<string, DocumentChoiceRules>> = {
  // Goods change hands on them.
  [OUTPUT.deliveryNote]: { signs: "always" },
  [OUTPUT.outsourceSlip]: { signs: "always" },
  [OUTPUT.receiptSlip]: { signs: "always", note: "never" },
  // Its lines are without VAT, and its totals always say the VAT: nothing to choose.
  [OUTPUT.purchaseOrder]: { signs: "on" },
  [OUTPUT.traveler]: { photos: "on", note: "never" },
  [OUTPUT.commandCards]: { note: "never" },
  [OUTPUT.pickList]: INSIDE,
  [OUTPUT.nonconformityReport]: INSIDE,
  [OUTPUT.actionForm]: INSIDE,
  [OUTPUT.equipmentCard]: INSIDE,
  // The customer may ask for it with the goods.
  [OUTPUT.inspectionReport]: { signs: "on" },
};

export { DOCUMENT_RULES };
