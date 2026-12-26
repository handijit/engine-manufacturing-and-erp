// A button that drops its work's promise (`onClick={() => void …}`) stands still until the answer
// and takes a second press. It returns the promise: app-kit's buttons and menus are at work until it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");
const DROPPED = [
  // A handler given in place, to a button, a row, a page's step, its menu or its statement.
  /on(?:Click|Select|Print|Export|RowActivate|Open)(?:=\{|: )(?:\([^)]*\)|\w+) =>\s*void (?=\w)/g,
  // The same with a body: a row's button that does not open its row.
  /event\.stopPropagation\(\);\s*void (?=\w)/g,
  // A handler with a name of its own.
  /\): void =>\s*void (?=\w)/g,
];
/** A message's own action goes with its press. */
const isOfMessage = (before: string): boolean =>
  /action: \{\s*label: [^{}]*$/.test(before);
const droppedIn = (text: string): string[] =>
  DROPPED.flatMap((dropped) => [...text.matchAll(dropped)])
    .filter(({ index }) => !isOfMessage(text.slice(0, index)))
    .map(({ index }) => text.slice(index, index + 60).replace(/\s+/g, " "));

it("has no button that drops the promise of its work", () => {
  const found = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) =>
      droppedIn(readFileSync(join(ROOT, file), "utf8")).map(
        (handler) => `${file}: ${handler}`
      )
    );
  expect(found).toEqual([]);
});

it("knows a dropped promise in each of its shapes", () => {
  expect(droppedIn('onClick={() => void act("a")}')).toHaveLength(1);
  expect(droppedIn("onSelect: () =>\n  void print(paper),")).toHaveLength(1);
  expect(droppedIn("event.stopPropagation();\n void show(id);")).toHaveLength(
    1
  );
  expect(droppedIn("const x = (): void => void act();")).toHaveLength(1);
  expect(droppedIn("onClick={() => act()}")).toEqual([]);
  expect(
    droppedIn('action: {\n label: "Geri al",\n onClick: () => void undo() }')
  ).toEqual([]);
});
