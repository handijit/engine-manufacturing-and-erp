// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The screens are in `screens.ts`.
import { join } from "node:path";

import {
  assertQaPassed,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";

import { PROGRAM } from "../program";
import { button, menu, settings, tab } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";
import { asPage, screens } from "./screens";

test("QA gates", async () => {
  test.setTimeout(60 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: screens({ hasDialogs: true }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report"),
  });
  await app.close();
  assertQaPassed(report);
});

test("QA guided tours", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    tours: {
      open: () => page.getByText("Yardım", { exact: true }).first().click(),
    },
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/tours"),
    checks: ["tours"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA imports", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const list = (item: string, name: RegExp) => async (at: QaPage) => {
    await menu(asPage(at), item);
    await tab(asPage(at), name);
  };
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    imports: {
      open: async (at) => {
        await settings(asPage(at), "İçe ve dışa aktarma");
        await button(asPage(at), "İçe aktarmayı başlat").click();
      },
      values: {
        "party.contact": { kind: "Müşteri" },
        "catalog.product": {
          type: "Hammadde",
          unit: "Adet",
          expiry_kind: "Tarihi yok",
        },
        "workorders.order": { product: "Meşe yemek masası" },
      },
      names: { "workorders.order": "product" },
      lists: {
        "party.contact": list("Siparişler", /^Müşteriler/),
        "catalog.product": list("Ürünler ve reçeteler", /^Tümü/),
        "bom.workcenter": list("Atölye", /^İş istasyonları/),
        "staff.employee": list("Personel", /^Tümü/),
        "workorders.order": list("Üretim emirleri", /^Tümü/),
        "equipment.equipment": list("Bakım", /^Makineler/),
      },
    },
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/imports"),
    checks: ["imports"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost("Demir Makina");
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: screens({ hasDialogs: false }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/read-only"),
  });
  await app.close();
  assertQaPassed(report);
});
