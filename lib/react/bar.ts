import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import { BAR_LISTS } from "@handijitcom/engine-manufacturing-and-erp";
import type { BarFigure } from "@handijitcom/engine-manufacturing-and-erp";

import type { Route } from "./routes";

/** Every order, narrowed to what the figure counts. */
const openOf = (id: BarFigure): Route => ({
  view: "work-orders",
  tab: "all",
  filters: BAR_LISTS[id].filters,
});

/** The figures under every screen, each of the list it opens (`dashboard.bar`). */
const BAR: ProgramBar<Route> = {
  items: [
    { id: "open", label: "Açık emir", kind: "count", open: openOf("open") },
    {
      id: "late",
      label: "Geciken",
      kind: "count",
      open: openOf("late"),
      isWarning: true,
    },
    {
      id: "short",
      label: "Eksik malzeme",
      kind: "count",
      open: openOf("short"),
      isWarning: true,
    },
  ],
  read: (run) => run<Readonly<Record<BarFigure, number>>>("dashboard.bar"),
};

export { BAR };
