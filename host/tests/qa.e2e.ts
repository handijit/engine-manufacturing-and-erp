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
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const GROUP = 5;
const ALL = screens({ hasDialogs: true });
for (let from = 0; from < ALL.length; from += GROUP) {
  const group = ALL.slice(from, from + GROUP);
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Makina", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      routes: group,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(page, qa, {
      out: join(import.meta.dirname, `../qa-report/buttons-${from / GROUP}`),
      checks: ["buttons"],
    });
    await app.close();
    assertQaPassed(report);
  });
}

// Every field of every dialog, written in the moment it opens: nothing typed is lost.
test("QA typing", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: ALL,
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/typing"),
    checks: ["typing"],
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
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});
