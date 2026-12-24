import { Reference, useOpen } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import { NONE } from "./kit";
import type { Route } from "./routes";

/** The page of a record by its definition's id; a small list's records have none. */
const PAGE_OF: Readonly<Record<string, Route["view"]>> = {
  customer_order: "order",
  shipment: "shipment",
  contact: "contact",
  work_order: "work-order",
  outsource_job: "outsource",
  lot: "lot",
  receipt: "receipt",
  supplier_return: "supplier-return",
  package: "package",
  recall: "recall",
  inspection: "inspection",
  nonconformity: "nonconformity",
  corrective_action: "action",
  equipment: "equipment",
  purchase_order: "purchase-order",
  product: "product",
};

/** A name that leads to its record's page. */
const Link = ({
  id,
  text,
  view,
}: {
  readonly view: Route["view"];
  readonly id: unknown;
  readonly text: unknown;
}): ReactElement => {
  const open = useOpen<Route>();
  return (
    <Reference
      text={(text ?? NONE) as string}
      onOpen={open(view, (id ?? null) as string | null)}
    />
  );
};

export { Link, PAGE_OF };
