import type { OperationEvent } from "./lists";

/** The prefixes of the codes the workshop reads (engine document 5.2, "Okutma yönlendirmesi"). */
const SCAN_PREFIX = Object.freeze({
  operation: "OP",
  command: "CMD",
  reason: "RSN",
  number: "NUM",
  employee: "PER",
});

/** The command cards: what is printed under the barcode and the event it writes. */
const SCAN_COMMANDS = Object.freeze({
  BASLAT: { label: "Başlat", event: "start" },
  DURAKLAT: { label: "Duraklat", event: "pause" },
  DEVAM: { label: "Devam", event: "resume" },
  BITIR: { label: "Bitir", event: "finish" },
  SAGLAM: { label: "Sağlam", event: "good" },
  FIRE: { label: "Fire", event: "scrap" },
  DURUS: { label: "Duruş", event: "down_start" },
  DURUSBITTI: { label: "Duruş bitti", event: "down_end" },
  IPTAL: { label: "İptal", event: null },
} as const satisfies Readonly<
  Record<
    string,
    { readonly label: string; readonly event: OperationEvent | null }
  >
>);
/** The keys beside the ten digits. */
const SCAN_KEYS = Object.freeze({ ONAY: "Onay", SIL: "Sil" });

/** A card's code: a code that already begins with its prefix is not given it twice. */
const scanCode = (kind: keyof typeof SCAN_PREFIX, code: string): string => {
  const prefix = `${SCAN_PREFIX[kind]}-`;
  return code.toUpperCase().startsWith(prefix) ? code : `${prefix}${code}`;
};
/** The code of an operation on the föy: its order's number and its place. */
const operationCode = (order: string, seq: number): string =>
  scanCode("operation", `${order}-${String(seq)}`);

export { operationCode, SCAN_COMMANDS, SCAN_KEYS, SCAN_PREFIX, scanCode };
