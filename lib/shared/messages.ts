import type { JsonValue } from "@handijitcom/data";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {müşteri}, {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([]);

/** The keys of the engine's settings. */
const SETTING = Object.freeze({
  /** The warehouses the program uses, by what for (`WarehouseRole`). */
  warehouses: "stock.warehouses",
  /** Genel gider: a rate over material and conversion (`Pct2`). */
  overheadRate: "costing.overheadRate",
  /** What a material costs: its last purchase price or the weighted average. */
  costPrice: "costing.costPrice",
  /** Whether every received lot waits in quarantine, a control plan or not. */
  quarantineReceipts: "stock.quarantineReceipts",
});

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  [SETTING.warehouses]: {},
  [SETTING.overheadRate]: 1_500,
  [SETTING.costPrice]: "last",
  [SETTING.quarantineReceipts]: false,
});

export type { MessageText };
export { MESSAGE_TEXTS, SETTING, SETTING_DEFAULTS };
