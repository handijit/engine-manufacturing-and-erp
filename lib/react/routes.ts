import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type Filters = Readonly<Record<string, unknown>>;
/** A list page: the tab it opens on and what it is narrowed to (a tile of Bugün). */
type ListRoute<View extends string> = {
  readonly view: View;
  readonly tab?: string;
  readonly filters?: Filters;
};
/** A record's page and the tab it opens on. */
type RecordRoute<View extends string> = {
  readonly view: View;
  readonly id: string;
  readonly tab?: string;
};

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | ListRoute<
      | "orders"
      | "work-orders"
      | "workshop"
      | "stock"
      | "quality"
      | "maintenance"
      | "purchasing"
      | "products"
      | "staff"
    >
  | RecordRoute<
      | "order"
      | "shipment"
      | "contact"
      | "work-order"
      | "outsource"
      | "lot"
      | "receipt"
      | "supplier-return"
      | "package"
      | "recall"
      | "inspection"
      | "nonconformity"
      | "action"
      | "equipment"
      | "purchase-order"
      | "product"
      | "report"
    >
  /** Sevk et: of an order, of a closed box, or of what a customer takes without either. */
  | {
      readonly view: "new-shipment";
      readonly order?: string;
      readonly box?: string;
    }
  /** Mal kabul: of an order given to a supplier, or without one. */
  | {
      readonly view: "new-receipt";
      readonly order?: string;
      /** The supplier whose page it is opened from. */
      readonly contact?: string;
    }
  | { readonly view: "reports" }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

type ListView = Extract<Route, { readonly filters?: Filters }>["view"];

const WRITE_VIEWS: ReadonlySet<Route["view"]> = new Set([
  "new-receipt",
  "new-shipment",
]);
/** The pages that are a form from the start: a read-only program opens none of them. */
const isWriteRoute = ({ view }: Route): boolean => WRITE_VIEWS.has(view);

export type { ListView, Route };
export { isWriteRoute };
