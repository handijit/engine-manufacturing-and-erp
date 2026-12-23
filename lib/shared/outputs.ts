/** The printed papers of the engine (engine document section 6.3), by the code a page asks with. */
const OUTPUT = Object.freeze({
  traveler: "traveler",
  pickList: "pick-list",
  commandCards: "command-cards",
  receiptSlip: "receipt-slip",
  deliveryNote: "delivery-note",
  purchaseOrder: "purchase-order",
  outsourceSlip: "outsource-slip",
  genealogy: "genealogy",
  inspectionReport: "inspection-report",
  nonconformityReport: "nonconformity-report",
  actionForm: "action-form",
  equipmentCard: "equipment-card",
} as const);

/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [OUTPUT.traveler]: "Üretim föyü",
  [OUTPUT.pickList]: "Malzeme çekme listesi",
  [OUTPUT.commandCards]: "Atölye kartları",
  [OUTPUT.receiptSlip]: "Mal kabul fişi",
  [OUTPUT.deliveryNote]: "Sevk fişi",
  [OUTPUT.purchaseOrder]: "Tedarikçi sipariş formu",
  [OUTPUT.outsourceSlip]: "Fason sevk fişi",
  [OUTPUT.genealogy]: "Lot izlenebilirlik raporu",
  [OUTPUT.inspectionReport]: "Kontrol raporu",
  [OUTPUT.nonconformityReport]: "Uygunsuzluk raporu",
  [OUTPUT.actionForm]: "Düzeltici faaliyet formu",
  [OUTPUT.equipmentCard]: "Makine ve kalıp kartı",
});

/** The sizes a lot's or a package's label is printed on; `A4` is a sheet of fourteen. */
const LABEL_SIZES = Object.freeze({
  lot: ["60x40", "100x50", "A4"],
  package: ["100x50", "100x150", "A4"],
} as const);

export { LABEL_SIZES, OUTPUT, OUTPUT_NAMES };
