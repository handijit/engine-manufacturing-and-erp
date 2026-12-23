// What a record keeps, a screen asks for: a field no window names could only be written by an
// import.
import { auditRecordFields } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { ALL_RECORDS } from "../lib/index";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("asks for every field a record keeps", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  expect(
    auditRecordFields({
      records: ALL_RECORDS,
      pages: PAGES,
      // The plan's window draws the whole record; no page names its rows.
      elsewhere: ["control_plan.points"],
    })
  ).toEqual([]);
});
