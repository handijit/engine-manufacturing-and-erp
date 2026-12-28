// A list a screen asks for by something its record does not know is refused, and a screen that shows
// only what arrived shows nothing: every filter written in the screens is one the lists
// take, and the data process answers each of them.
import { readdirSync, readFileSync } from "node:fs";

import { ALL_RECORDS } from "@handijitcom/engine-manufacturing-and-erp";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import { expect, test } from "vitest";

import { openShop } from "./support/shop";

const SCREENS = new URL("../lib/react/", import.meta.url);
const RECORDS = ALL_RECORDS as readonly RecordDefinition[];
/** The lists of the files whose tabs name none beside their filters. */
const TABS_OF: Readonly<Record<string, string>> = {};
/** How far before its filters a list is named. */
const NEAR = 420;

type Asked = {
  readonly file: string;
  readonly channel: string;
  readonly name: string;
  /** The choices written beside it. */
  readonly values: readonly string[];
};

const BODY = "((?:[^{}]|\\{[^{}]*\\})*)";

/** What the screens narrow their lists by, each with the list it is asked of. */
const asked = (): { readonly found: Asked[]; readonly lost: string[] } => {
  const files = (readdirSync(SCREENS, { recursive: true }) as string[]).filter(
    (file) => file.endsWith(".tsx")
  );
  const texts = files.map(
    (file) => [file, readFileSync(new URL(file, SCREENS), "utf8")] as const
  );
  // `const CUSTOMERS = { kind: ["customer"] } as const;`
  const constants = new Map(
    texts.flatMap(([, text]) =>
      [
        ...text.matchAll(
          new RegExp(`const ([A-Z_]+) = \\{${BODY}\\} as const`, "gu")
        ),
      ].map(([, name, body]) => [name, body] as const)
    )
  );
  const known = new Map(
    RECORDS.flatMap(({ channel, id }) => [
      [channel, channel],
      [`${channel}:list`, channel],
      [`=${id}`, channel],
    ])
  );
  const found: Asked[] = [];
  const lost: string[] = [];
  for (const [file, text] of texts) {
    const places = [
      ...text.matchAll(
        new RegExp(
          `\\bfilters(?:: |=\\{)(?:\\(\\w*\\) => \\()?(?:\\{${BODY}\\}|([A-Z_]+)\\b)`,
          "gu"
        )
      ),
    ];
    for (const place of places) {
      const [, written, constant] = place;
      const body =
        written ?? constants.get(constant as string) ?? `lost: ${constant}`;
      const before = text.slice(Math.max(0, place.index - NEAR), place.index);
      const named = [
        ...before.matchAll(/(record(?:=|: ))?"([\w.-]+(?::list)?)"/gu),
      ]
        .map(
          ([, record, name]) =>
            known.get(name as string) ??
            (record === undefined ? undefined : known.get(`=${name as string}`))
        )
        .filter((channel) => channel !== undefined);
      const channel = named.at(-1) ?? TABS_OF[file];
      const names = [
        ...body.matchAll(
          /(?:^|,)\s*(?:\.\.\.\w+|"?([\w-]+)"?\s*(?::\s*((?:\[[^\]]*\]|[^,[])*))?)/gu
        ),
      ].filter(([, name]) => name !== undefined);
      if (channel === undefined && names.length > 0)
        lost.push(`${file}: ${body.trim()}`);
      else
        for (const [, name, value = ""] of names)
          found.push({
            file,
            channel: channel as string,
            name: name as string,
            values: /^\["/u.test(value)
              ? [...value.matchAll(/"([\w-]+)"/gu)].map(
                  ([, each]) => each as string
                )
              : [],
          });
    }
  }
  return { found, lost };
};

const { found, lost } = asked();
const filterOf = ({ channel, name }: Asked) =>
  RECORDS.find((record) => record.channel === channel)?.list.filters?.find(
    ({ id }) => id === name
  );

test("the lists take every filter the screens send", () => {
  expect(lost).toEqual([]);
  expect(found.length).toBeGreaterThan(30);
  expect(found.filter((each) => filterOf(each) === undefined)).toEqual([]);
});

test("the data process answers every filter the screens send", () => {
  const { call } = openShop();
  for (const each of found) {
    const { kind } = filterOf(each) as { kind: string };
    const value =
      kind === "boolean"
        ? true
        : kind === "date-range"
          ? { from: "2026-12-01", to: "2026-12-31" }
          : each.values.length > 0
            ? each.values
            : null;
    if (value === null) continue;
    expect(
      call<{ rows: unknown[] }>(`${each.channel}:list`, {
        filters: { [each.name]: value },
      }).rows,
      `${each.file}: ${each.channel} ${each.name}`
    ).toBeInstanceOf(Array);
  }
});

test("no screen narrows a list to some days by itself: what is years old is there when it opens", () => {
  expect(found.filter((each) => filterOf(each)?.kind === "date-range")).toEqual(
    []
  );
});
