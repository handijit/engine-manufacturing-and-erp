import { defineRecord } from "@handijitcom/engine-kit";

import { REASON_KIND_OPTIONS } from "../lists";

/** Neden (`shopfloor.reason`): why a machine stood still or a piece was scrapped; its card is read. */
const REASON = defineRecord({
  id: "reason",
  module: "shopfloor",
  class: "main",
  channel: "shopfloor.reason",
  terms: { one: "reason", many: "reason.plural" },
  fields: {
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      options: REASON_KIND_OPTIONS,
    },
    code: {
      kind: "code",
      label: "Kod",
      search: true,
      help: "Neden kartında okutulur. Boş bırakılırsa program verir.",
    },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 60,
    },
    planned: {
      kind: "boolean",
      label: "Planlı duruş",
      visibleWhen: { field: "kind", is: "downtime" },
      help: "Mola ve planlı bakım gibi, beklenen duruşlar.",
    },
  },
  title: "name",
  list: {
    columns: [{ field: "kind" }, { field: "code" }, { field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [{ id: "kind", label: "Tür", field: "kind", kind: "choice" }],
  },
});

export { REASON };
