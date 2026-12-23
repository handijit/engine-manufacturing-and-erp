import { today } from "@handijitcom/date";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  DISPOSAL_REASON_OPTIONS,
  LABEL_SIZES,
  RETURN_REASON_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { ReactElement } from "react";

import { ActionForm } from "./form";
import { quantity } from "./kit";
import { supplierOnly } from "./refs";
import type { Route } from "./routes";
import type { Steps } from "./steps";

const SIZE_NAMES: Readonly<Record<string, string>> = {
  "60x40": "60 × 40 mm",
  "100x50": "100 × 50 mm",
  "100x150": "100 × 150 mm",
  A4: "A4 (14'lü etiket)",
};
const CHANNELS = {
  lot: "stock.lot.labels",
  package: "trace.package.labels",
} as const;

/** Etiket bas: which size and how many of each; the preview prints them. */
const LabelsDialog = ({
  ids,
  kind,
  onClose,
}: {
  readonly kind: keyof typeof LABEL_SIZES;
  readonly ids: readonly string[];
  readonly onClose: () => void;
}): ReactElement => {
  const { call, show } = useEngine();
  const sizes = LABEL_SIZES[kind];
  return (
    <ActionForm
      title="Etiket bas"
      submitLabel="Önizle"
      isWrite={false}
      isDirty={false}
      onClose={onClose}
      fields={{
        size: {
          kind: "choice",
          label: "Etiket boyu",
          required: true,
          options: sizes.map((value) => ({
            value,
            label: SIZE_NAMES[value] as string,
          })),
        },
        copies: {
          kind: "integer",
          label: ids.length === 1 ? "Kaç tane" : "Her birinden kaç tane",
          required: true,
          min: 1,
          max: 999,
        },
      }}
      initial={{ size: sizes[0], copies: 1 }}
      onSubmit={async ({ copies, size }) => {
        const sheet = await call<Parameters<typeof show>[0]>(CHANNELS[kind], {
          size,
          items: ids.map((id) => ({ id, copies })),
        });
        onClose();
        show(sheet);
      }}
    />
  );
};

/** İrsaliye no yaz: the number of the e-irsaliye or of the printed one, written later too. */
const askDispatchNo = (
  steps: Steps,
  channel: string,
  /** The paper, as the operation asks for it. */
  of: Readonly<Record<string, string>>,
  dispatchNo: unknown
): void =>
  steps.form({
    channel,
    title: "İrsaliye no",
    description: "e-İrsaliyenin ya da matbu sevk irsaliyesinin numarası.",
    submitLabel: "Kaydet",
    done: "İrsaliye no kaydedildi.",
    canUndo: true,
    fields: {
      dispatchNo: { kind: "text", label: "İrsaliye no", maxLength: 40 },
    },
    initial: { dispatchNo },
    input: (values) => ({ ...of, dispatchNo: values["dispatchNo"] ?? "" }),
  });

/** Goods an action starts from. */
type Goods = {
  readonly product: string;
  readonly unit: string;
  readonly lot: string | null;
  readonly there: number;
};

/** İmha et: goods that are destroyed or lost, with the reason. */
const dispose = (
  steps: Steps,
  { lot, product, there, unit }: Goods,
  isExpired = false
): void =>
  steps.form({
    channel: "stock.dispose",
    title: "İmha et",
    description: `Stokta ${quantity(there, unit)} var. İmha geri alınmaz.`,
    submitLabel: "İmha et",
    done: "İmha yazıldı.",
    fields: {
      quantity: {
        kind: "number",
        label: `Miktar (${unit})`,
        scale: "qty4",
        required: true,
        min: 1,
      },
      reason: {
        kind: "choice",
        label: "Neden",
        required: true,
        options: DISPOSAL_REASON_OPTIONS,
      },
      note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    },
    initial: { quantity: there, ...(isExpired ? { reason: "use_by" } : {}) },
    input: ({ note, ...values }) => ({
      ...values,
      note: note ?? "",
      product,
      lot,
    }),
  });

/** Tedarikçiye iade et: goods that go back, by lots, with the reason. */
const giveBack = (
  steps: Steps,
  navigate: (route: Route) => void,
  initial: {
    readonly contact?: unknown;
    readonly goods?: Omit<Goods, "unit">;
  } = {}
): void => {
  const { contact, goods } = initial;
  steps.form({
    channel: "stock.return.post",
    title: "Tedarikçiye iade et",
    submitLabel: "İade et",
    done: "İade yazıldı.",
    fields: {
      contact: {
        kind: "ref",
        label: "Tedarikçi",
        record: "contact",
        display: "name",
        table: "party_contact",
        required: true,
      },
      date: { kind: "date", label: "Tarih", required: true },
      reason: {
        kind: "choice",
        label: "Neden",
        required: true,
        options: RETURN_REASON_OPTIONS,
      },
      dispatchNo: {
        kind: "text",
        label: "İrsaliye no",
        maxLength: 40,
        help: "Sonra da yazılır.",
      },
      lines: {
        kind: "rows",
        label: "İade edilen",
        required: true,
        maxRows: 500,
        columns: {
          product: {
            kind: "ref",
            label: "Ürün",
            record: "product",
            display: "name",
            table: "product_product",
            required: true,
          },
          lot: {
            kind: "ref",
            label: "Lot",
            record: "lot",
            display: "lot_no",
            table: "stock_lot",
          },
          quantity: {
            kind: "number",
            label: "Miktar",
            scale: "qty4",
            required: true,
            min: 1,
          },
        },
      },
      note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    },
    renderField: supplierOnly,
    initial: {
      date: today(),
      contact: contact ?? null,
      lines:
        goods === undefined
          ? []
          : [
              {
                product: goods.product,
                lot: goods.lot,
                quantity: goods.there,
              },
            ],
    },
    input: ({ dispatchNo, note, ...values }) => ({
      ...values,
      dispatchNo: dispatchNo ?? "",
      note: note ?? "",
    }),
    then: ({ id }: { readonly id: string }) =>
      navigate({ view: "supplier-return", id }),
  });
};

export { askDispatchNo, dispose, giveBack, LabelsDialog };
