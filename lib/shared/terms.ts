import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a sector may say one
 * its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  contact: "Firma",
  "contact.plural": "Firmalar",
  "contact.acc": "firmayı",
  customer: "Müşteri",
  "customer.plural": "Müşteriler",
  "customer.acc": "müşteriyi",
  supplier: "Tedarikçi",
  "supplier.plural": "Tedarikçiler",
  "supplier.acc": "tedarikçiyi",
  product: "Ürün",
  "product.plural": "Ürünler",
  "product.acc": "ürünü",
  recipe: "Reçete",
  "recipe.plural": "Reçeteler",
  "recipe.acc": "reçeteyi",
  workcenter: "İş istasyonu",
  "workcenter.plural": "İş istasyonları",
  "workcenter.acc": "iş istasyonunu",
  workOrder: "Üretim emri",
  "workOrder.plural": "Üretim emirleri",
  "workOrder.acc": "üretim emrini",
  warehouse: "Depo",
  "warehouse.plural": "Depolar",
  "warehouse.acc": "depoyu",
  reason: "Neden",
  "reason.plural": "Nedenler",
  "reason.acc": "nedeni",
  employee: "Çalışan",
  "employee.plural": "Çalışanlar",
  "employee.acc": "çalışanı",
});

export { ENGINE_TERMS };
