import type { MenuItemId } from "@handijitcom/engine-manufacturing-and-erp";
import type { ReactNode } from "react";
import {
  BarChart,
  BoxSeam,
  CartPlus,
  ClipboardCheck,
  ClipboardData,
  Diagram3,
  Gear,
  GearWideConnected,
  House,
  PersonBadge,
  ReceiptCutoff,
  Wrench,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
  orders: {
    label: "Siparişler",
    route: { view: "orders" },
    matches: ["order", "shipment", "new-shipment", "contact"],
    icon: <ReceiptCutoff />,
  },
  workOrders: {
    label: "Üretim emirleri",
    route: { view: "work-orders" },
    matches: ["work-order"],
    icon: <ClipboardData />,
  },
  workshop: {
    label: "Atölye",
    route: { view: "workshop" },
    matches: ["outsource"],
    icon: <GearWideConnected />,
  },
  stock: {
    label: "Stok",
    route: { view: "stock" },
    matches: [
      "lot",
      "receipt",
      "new-receipt",
      "supplier-return",
      "package",
      "recall",
    ],
    icon: <BoxSeam />,
  },
  quality: {
    label: "Kalite",
    route: { view: "quality" },
    matches: ["inspection", "nonconformity", "action"],
    icon: <ClipboardCheck />,
  },
  maintenance: {
    label: "Bakım",
    route: { view: "maintenance" },
    matches: ["equipment"],
    icon: <Wrench />,
  },
  purchasing: {
    label: "Satın alma",
    route: { view: "purchasing" },
    matches: ["purchase-order"],
    icon: <CartPlus />,
  },
  products: {
    label: "Ürünler ve reçeteler",
    route: { view: "products" },
    matches: ["product"],
    icon: <Diagram3 />,
  },
  staff: {
    label: "Personel",
    route: { view: "staff" },
    icon: <PersonBadge />,
  },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report"],
    icon: <BarChart />,
  },
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };
