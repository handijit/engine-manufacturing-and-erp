// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The screens are in `screens.ts`.
import { join } from "node:path";

import {
  DEFAULT_ALLOW,
  assertQaPassed,
  defineQa,
  electronHooks,
  engineOf,
  keepScreenList,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";

import { PROGRAM } from "../program";
import { pressedOf } from "./buttons";
import { button, menu, settings, tab } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";
import { asPage, screens } from "./screens";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

/** The printed cards of the workshop, which are read as barcodes; never a record. */
const ALLOW = [
  ...DEFAULT_ALLOW,
  /atölye(?:de)? kart\p{L}*/iu,
  /(?:barkod|komut|neden|sayı|onay|başlat|sağlam|fire|personel) kart\p{L}*/iu,
  /makine (?:ve kalıp )?kart\p{L}*/iu,
  "Föy ve kartlar",
  "kart okut",
  "Kartları kesip istasyona asın",
];

/** Leaves a half-filled screen; it names no screen itself. */
const LEAVE = "Sil ve çık";

/** Where a control lands that is not named like its screen: the tiles of Bugün. */
const LANDINGS: readonly (readonly [RegExp, string])[] = [
  [/^(?:Termini gelen|Eksik malzemeli)/u, "Üretim emirleri"],
  [/^Bugün üretilen/u, "Günlük üretim"],
  [/^Bekleyen kontroller/u, "Kalite"],
  [/^Bakım ve arıza/u, "Bakım"],
  [/arızalı$/u, "Bakım"],
  // The last order of a product, on its "Maliyet".
  [/^Emri aç$/u, "Üretim emirleri"],
  // The figures of the bar, whatever they read that day.
  [/^(?:Açık emir|Geciken|Eksik malzeme) [\d•]/u, "Üretim emirleri"],
];
const TARGETS = new Proxy<Record<string, string>>(
  {},
  {
    get: (_, label) =>
      LANDINGS.find(([begins]) => begins.test(String(label)))?.[1],
  }
);

test("QA gates", async () => {
  test.setTimeout(60 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Makina", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    engine: ENGINE,
    allow: ALLOW,
    targets: TARGETS,
    routes: screens({ hasDialogs: true }),
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS, "screens"),
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const ALL = screens({ hasDialogs: true });
for (const [at, { buttons, routes: group }] of pressedOf(ALL).entries()) {
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, { company: "Demir Makina", isSample: true });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
      allow: ALLOW,
      targets: TARGETS,
      routes: group,
      buttons,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(
      page,
      { ...qa, genericVerbs: [...qa.genericVerbs, LEAVE] },
      {
        out: join(REPORTS, `buttons-${String(at)}`),
        checks: ["buttons"],
      }
    );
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
    engine: ENGINE,
    allow: ALLOW,
    targets: TARGETS,
    routes: ALL,
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS, "typing"),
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
    engine: ENGINE,
    allow: ALLOW,
    targets: TARGETS,
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    tours: {
      open: () =>
        page
          .getByText("Yardım", { exact: true })
          .filter({ visible: true })
          .first()
          .click(),
    },
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS, "tours"),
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
    engine: ENGINE,
    allow: ALLOW,
    targets: TARGETS,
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
        "equipment.equipment": { workcenter: "Kesim" },
      },
      names: { "workorders.order": "product" },
      lists: {
        "party.contact": list("Siparişler", /^Müşteriler/),
        "catalog.product": list("Ürünler ve reçeteler", /^Tümü/),
        "bom.workcenter": list("Atölye", /^İş istasyonları/),
        "staff.employee": list("Personel", /^Tümü/),
        // The sample has orders of this product too, but none that is a draft like the one brought in.
        "workorders.order": list("Üretim emirleri", /^Taslak/),
        "equipment.equipment": list("Bakım", /^Makineler/),
      },
    },
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS, "imports"),
    checks: ["imports"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost("Demir Makina");
  const qa = defineQa({
    // What the read-only program shows is not all a screen has: its report counts for no list.
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    allow: ALLOW,
    targets: TARGETS,
    routes: screens({ hasDialogs: false }),
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS, "read-only"),
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Last: what passed above, for the programs of this engine to leave out of their own runs.
test("QA screen list", () => {
  keepScreenList({
    reports: REPORTS,
    engine: ENGINE,
    program: PROGRAM,
    file: join(ROOT, "qa-screens.json"),
  });
});
