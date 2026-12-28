import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import { ALL_RECORDS } from "@handijitcom/engine-manufacturing-and-erp";
import type { MfgProgramDefinition } from "@handijitcom/engine-manufacturing-and-erp";
import type { SearchHit } from "@handijitcom/app-kit/react";
import { useNavigation } from "@handijitcom/app-kit/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { HELP } from "./help";
import { MENU, SETTINGS_ITEM } from "./menu";
import { ContactPage } from "./pages/ContactPages";
import { LotPage } from "./pages/LotPage";
import { EquipmentPage, MaintenancePage } from "./pages/MaintenancePages";
import { OrderPage, OrdersPage, ShipmentPage } from "./pages/OrderPages";
import { PackagePage, RecallPage } from "./pages/PackagePages";
import { ProductPage, ProductsPage } from "./pages/ProductPages";
import { PurchaseOrderPage, PurchasingPage } from "./pages/PurchasingPages";
import {
  ActionPage,
  InspectionPage,
  NonconformityPage,
  QualityPage,
} from "./pages/QualityPages";
import {
  NewReceiptPage,
  ReceiptPage,
  SupplierReturnPage,
} from "./pages/ReceiptPages";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { SettingsScreen } from "./pages/SettingsScreen";
import { ShipPage } from "./pages/ShipPage";
import { StaffPage } from "./pages/StaffPage";
import { StockPage } from "./pages/StockPages";
import { TodayPage } from "./pages/TodayPage";
import { WorkOrderPage, WorkOrdersPage } from "./pages/WorkOrderPages";
import { OutsourcePage, WorkshopPage } from "./pages/WorkshopPages";
import { PapersProvider } from "./papers";
import { isWriteRoute } from "./routes";
import type { Route } from "./routes";
import { GlobalScan, WorkshopProvider } from "./scan";
import { toursOf } from "./tours";

type MfgProgramProps = {
  readonly program: MfgProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
};

/** The tab a route names, for a page that keeps its own first tab otherwise. */
const tabOf = ({ tab }: { readonly tab?: string }): { tab?: string } =>
  tab === undefined ? {} : { tab };
type ListRoute = {
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
};
const listOf = ({ filters, ...route }: ListRoute): ListRoute => ({
  ...tabOf(route),
  ...(filters === undefined ? {} : { filters }),
});
/** A list opened with other filters is another list; a change of its tab keeps the page. */
const listKey = ({ filters }: ListRoute): string =>
  JSON.stringify(filters ?? {});

/** A search result's page, by the kind the engine gives it. */
const PAGES = {
  customer_order: "order",
  work_order: "work-order",
  contact: "contact",
  product: "product",
  lot: "lot",
} as const;
const routeOf = ({ id, kind }: SearchHit): Route | null =>
  kind in PAGES
    ? { view: PAGES[kind as keyof typeof PAGES], id: String(id) }
    : null;
const KIND_LABELS = {
  customer_order: "Sipariş",
  work_order: "Üretim emri",
  contact: "Firma",
  product: "Ürün",
  lot: "Lot",
} as const;

/** Who is offered for new work; whoever left keeps their name where it was written. */
const REF_FILTERS = {
  corrective_action: { owner: { active: true } },
  breakdown: { reported_by: { active: true } },
} as const;

const screenOf = (route: Route, bridge: ProgramBridge): ReactNode => {
  switch (route.view) {
    case "today":
      return <TodayPage />;
    case "orders":
      return <OrdersPage key={listKey(route)} {...listOf(route)} />;
    case "order":
      return <OrderPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "shipment":
      return <ShipmentPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "new-shipment":
      return (
        <ShipPage
          key={`${route.order ?? ""}-${route.box ?? ""}`}
          {...(route.order === undefined ? {} : { order: route.order })}
          {...(route.box === undefined ? {} : { box: route.box })}
        />
      );
    case "contact":
      return <ContactPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "work-orders":
      return <WorkOrdersPage key={listKey(route)} {...listOf(route)} />;
    case "work-order":
      return <WorkOrderPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "workshop":
      return <WorkshopPage key={listKey(route)} {...listOf(route)} />;
    case "outsource":
      return <OutsourcePage key={route.id} id={route.id} {...tabOf(route)} />;
    case "stock":
      return <StockPage key={listKey(route)} {...listOf(route)} />;
    case "lot":
      return <LotPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "receipt":
      return <ReceiptPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "new-receipt":
      return (
        <NewReceiptPage
          key={route.order ?? ""}
          {...(route.order === undefined ? {} : { order: route.order })}
          {...(route.contact === undefined ? {} : { contact: route.contact })}
        />
      );
    case "supplier-return":
      return <SupplierReturnPage key={route.id} id={route.id} />;
    case "package":
      return <PackagePage key={route.id} id={route.id} {...tabOf(route)} />;
    case "recall":
      return <RecallPage key={route.id} id={route.id} />;
    case "quality":
      return <QualityPage key={listKey(route)} {...listOf(route)} />;
    case "inspection":
      return <InspectionPage key={route.id} id={route.id} />;
    case "nonconformity":
      return (
        <NonconformityPage key={route.id} id={route.id} {...tabOf(route)} />
      );
    case "action":
      return <ActionPage key={route.id} id={route.id} />;
    case "maintenance":
      return <MaintenancePage key={listKey(route)} {...listOf(route)} />;
    case "equipment":
      return <EquipmentPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "purchasing":
      return <PurchasingPage key={listKey(route)} {...listOf(route)} />;
    case "purchase-order":
      return (
        <PurchaseOrderPage key={route.id} id={route.id} {...tabOf(route)} />
      );
    case "products":
      return <ProductsPage key={listKey(route)} {...listOf(route)} />;
    case "product":
      return <ProductPage key={route.id} id={route.id} {...tabOf(route)} />;
    case "staff":
      return <StaffPage {...tabOf(route)} />;
    case "reports":
      return <ReportsScreen />;
    case "report":
      return <ReportDetailScreen key={route.id} id={route.id} />;
    case "import":
      return <ImportPage />;
    case "settings":
      // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
      return (
        <SettingsScreen
          bridge={bridge}
          {...(route.section === undefined ? {} : { section: route.section })}
        />
      );
  }
};

/** Opens what a key of the program asked for, on whatever screen is open. */
const KeyedScreen = ({
  onOpened,
  route,
}: {
  readonly route: Route | null;
  readonly onOpened: () => void;
}): null => {
  const navigation = useNavigation<Route>();
  useEffect(() => {
    if (route === null) return;
    navigation.navigate(route);
    onOpened();
  }, [navigation, onOpened, route]);
  return null;
};

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const MfgProgram: FC<MfgProgramProps> = ({ program, bridge }) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  const [asked, setAsked] = useState<Route | null>(null);
  const shortcuts = useMemo(
    () => [
      {
        id: "stock.receipt",
        shortcut: "F3",
        label: "Mal kabul",
        group: "Program",
        run: () => setAsked({ view: "new-receipt" }),
      },
    ],
    []
  );
  const opened = useCallback(() => setAsked(null), []);
  const items = useMemo(
    () => program.menu.map((id) => ({ id, ...MENU[id] })),
    [program]
  );
  const tours = useMemo(() => toursOf(program.menu), [program]);
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder="Emir, sipariş, ürün, lot ya da firma"
          kindLabels={KIND_LABELS}
        />
      }
      shortcuts={shortcuts}
      isWriteRoute={isWriteRoute}
      help={HELP}
      tours={tours}
      helpScreenOf={helpScreenOf}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects="ürünler"
          done={done}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={program}
          terms={program.lookup}
          records={ALL_RECORDS}
          refFilters={REF_FILTERS}
        >
          <PapersProvider bridge={bridge}>
            <WorkshopProvider>
              <GlobalScan />
              <KeyedScreen route={asked} onOpened={opened} />
              {program.isModuleOn("costing") ? (
                <DayStart channel="costing.standard.recompute">
                  {screenOf(route, bridge)}
                </DayStart>
              ) : (
                screenOf(route, bridge)
              )}
            </WorkshopProvider>
          </PapersProvider>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { MfgProgramProps };
export { MfgProgram };
