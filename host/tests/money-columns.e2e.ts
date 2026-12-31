// On the smallest window (1280×720) every amount is read whole without scrolling: a long text
// gives way, never the last column of money. Every list, record and report of the sample.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { launchHost, passFirstStart } from "./launch";

/** Leaves a half-filled page or window. */
const NONE = /^Sil ve (?:çık|kapat)$/u;

/** The money columns of the tables on the screen, and those past the edge of what is seen. */
const measure = (
  page: Page
): Promise<{ columns: number; hidden: readonly string[] }> =>
  page.evaluate(() => {
    const hidden: string[] = [];
    let columns = 0;
    for (const table of document.querySelectorAll("table")) {
      if (!table.checkVisibility()) continue;
      let edge = innerWidth;
      for (let box = table.parentElement; box; box = box.parentElement)
        if (getComputedStyle(box).overflowX !== "visible")
          edge = Math.min(edge, box.getBoundingClientRect().right);
      const heads = [...table.querySelectorAll("thead th")];
      const seen = new Map<string, number>();
      for (const cell of table.querySelectorAll<HTMLTableCellElement>(
        'tbody td[data-qa-kind="money"]'
      )) {
        const { right } = cell.getBoundingClientRect();
        const name = heads[cell.cellIndex]?.textContent?.trim() ?? "?";
        seen.set(name, Math.max(seen.get(name) ?? 0, right - edge));
      }
      columns += seen.size;
      for (const [name, over] of seen)
        if (over > 1)
          hidden.push(
            `${table.ariaLabel ?? "?"} [${name}] ${String(Math.round(over))} px`
          );
    }
    return { columns, hidden };
  });

test("every column of money is on the screen at 1280×720", async () => {
  test.setTimeout(45 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  await page.waitForFunction(() => innerWidth === 1280);
  const pane = page.locator(".hd-app-shell__content:visible");
  const found: string[] = [];
  let columns = 0;
  let records = 0;
  const look = async (where: string): Promise<void> => {
    // The rows are read after the page is drawn.
    await page.waitForTimeout(400);
    const seen = await measure(page);
    columns += seen.columns;
    found.push(...seen.hidden.map((each) => `${where}: ${each}`));
  };
  const menu = async (name: string): Promise<void> => {
    await page.getByRole("link", { name, exact: true }).first().click();
    await page.waitForTimeout(100);
    const leave = page.getByRole("button", { name: NONE });
    if (await leave.isVisible()) await leave.click();
  };
  /** Looks at the page and at each of its tabs, `each` on every one of them. */
  const tabs = async (
    where: string,
    each: (name: string, at: number) => Promise<void> = () => Promise.resolve()
  ): Promise<void> => {
    const all = pane.getByRole("tab");
    const many = await all.count();
    if (many === 0) {
      await look(where);
      await each(where, 0);
      return;
    }
    for (let at = 0; at < many; at += 1) {
      const name = `${where} › ${(await all.nth(at).innerText()).split("\n")[0] ?? ""}`;
      await all.nth(at).click();
      await look(name);
      await each(name, at);
    }
  };
  const names = await page
    .getByRole("navigation")
    .first()
    .getByRole("link")
    .allInnerTexts();
  expect(names.length).toBeGreaterThan(5);
  for (const name of names) {
    await menu(name);
    await page.waitForTimeout(200);
    const reports = pane.locator(".hd-reports__item");
    const many = await reports.count();
    if (many > 0) {
      for (let at = 0; at < many; at += 1) {
        await menu(name);
        const report = reports.nth(at);
        const title = await report.locator(".hd-reports__name").innerText();
        await report.click();
        await look(`${name} › ${title}`);
      }
      continue;
    }
    // Each tab's every record, once, with the tabs of its own page: an account's statement is as
    // wide as what is written in it. Windows are one form: the first is enough.
    const opened = new Set<string>();
    await tabs(name, async (where, at) => {
      const links = pane.locator("tbody tr [data-ui-record-link]");
      const titles = await links.allInnerTexts();
      for (const [index, title] of titles.entries()) {
        if (opened.has(title)) continue;
        opened.add(title);
        await links.nth(index).click();
        await page.waitForTimeout(300);
        if (await page.getByRole("dialog").isVisible()) {
          await look(`${where} › pencere`);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
          return;
        }
        await tabs(`${where} › ${title}`);
        await menu(name);
        if ((await pane.getByRole("tab").count()) > at)
          await pane.getByRole("tab").nth(at).click();
        await expect
          .poll(() => links.allInnerTexts(), {
            message: `${where}: the list after "${title}"`,
          })
          .toEqual(titles);
      }
    });
    records += opened.size;
  }
  await app.close();
  console.log(`${String(columns)} money columns, ${String(records)} records`);
  expect(found).toEqual([]);
  expect(columns).toBeGreaterThan(10);
});
