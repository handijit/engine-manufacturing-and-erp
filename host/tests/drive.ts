// What every host test does: go to a menu item or a settings section, answer the file dialogs.
import { expect } from "@playwright/test";
import type { ElectronApplication, Locator, Page } from "@playwright/test";

/** Answers the system's file dialogs, which no test can click. */
export const answerDialogs = (
  app: ElectronApplication,
  paths: { open: string; save: string }
) =>
  app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [open] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: save });
  }, paths);

export const menu = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).first().click();

export const settings = async (page: Page, section: string): Promise<void> => {
  await menu(page, "Ayarlar");
  await page
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: section, exact: true })
    .click();
};

/** Opens the record of the row with `text`: its own link is the first, the others open what it names. */
export const openRow = (page: Page, text: RegExp): Promise<void> =>
  page
    .getByRole("row", { name: text })
    .first()
    .locator("[data-ui-record-link]")
    .filter({ visible: true })
    .first()
    .click();

/**
 * Reads a code as a scanner does: the keys arrive as one burst from the computer, then Enter.
 * Playwright's own keyboard waits for the page after every key, which no scanner does.
 */
export const scan = (app: ElectronApplication, code: string): Promise<void> =>
  app.evaluate(
    ({ BrowserWindow }, keys) => {
      // The reader types where the keyboard is: the program, never the customer's monitor.
      const { webContents } = BrowserWindow.getAllWindows().find((window) =>
        window.isFocusable()
      ) as Electron.BrowserWindow;
      for (const key of keys) {
        // The group separator of a karekod has no key of its own: readers type it as Ctrl+].
        const isSeparator = key === "\u001D";
        const press = {
          keyCode: isSeparator ? "]" : key,
          modifiers: isSeparator
            ? (["control"] as const)
            : /^[A-Z]$/.test(key)
              ? (["shift"] as const)
              : [],
        };
        const send = (type: "keyDown" | "char" | "keyUp"): void =>
          webContents.sendInputEvent({
            type,
            keyCode: press.keyCode,
            modifiers: [...press.modifiers],
          });
        send("keyDown");
        if (key !== "Enter" && !isSeparator) send("char");
        send("keyUp");
      }
    },
    [...code, "Enter"]
  );

/** The field has the focus, also while another window of the computer is in front. */
export const isFocused = (field: Locator): Promise<void> =>
  expect
    .poll(() => field.evaluate((node) => node === document.activeElement))
    .toBe(true);

export const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();
export const dialog = (page: Page) => page.getByRole("dialog").last();
export const field = (box: Page | Locator, name: string | RegExp) =>
  box.getByRole("textbox", { name }).first();
export const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
export const said = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
/** Whether a choice is typed in; a short list is a button. */
const isTypedIn = (box: Locator): Promise<boolean> =>
  box.evaluate((node) => node.tagName === "INPUT");
/** The choice stands on what was taken. */
const isSetTo = async (box: Locator, text: string): Promise<void> => {
  if (await isTypedIn(box)) await expect(box).toHaveValue(new RegExp(text));
  else await expect(box).toContainText(text);
};
/** Finds a record by typing, as the keyboard does it: the list opens, Enter takes the first. */
export const find = async (box: Locator, text: string): Promise<void> => {
  const page = box.page();
  if (await isTypedIn(box)) await box.fill(text);
  else {
    await box.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.type(text);
  }
  await page
    .getByRole("option", { name: new RegExp(text) })
    .first()
    .waitFor();
  await page.keyboard.press("Enter");
  await isSetTo(box, text);
};
/** Takes an option of a short list with the keyboard. */
export const choose = async (box: Locator, text: string): Promise<void> => {
  const page = box.page();
  const option = page.getByRole("option", { name: text }).first();
  // The options may still be on their way when the box is drawn: it opens once it has them.
  await expect(async () => {
    await box.focus();
    if ((await box.getAttribute("aria-expanded")) !== "true")
      await page.keyboard.press("ArrowDown");
    await expect(option).toBeVisible({ timeout: 300 });
  }).toPass();
  // Down to it: letters typed at once would be a scanner's.
  for (let at = 0; at < 30; at += 1) {
    const isOn = await option.evaluate(
      (node, box) =>
        node.id !== "" &&
        box?.getAttribute("aria-activedescendant") === node.id,
      await box.elementHandle()
    );
    if (isOn) break;
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Enter");
  await isSetTo(box, text);
};

/** A day `count` days on, as a date field takes it: the program's day is Istanbul's. */
export const inDays = (count: number): string =>
  new Date(Date.now() + count * 86_400_000).toLocaleDateString("sv-SE", {
    timeZone: "Europe/Istanbul",
  });
/** The days the sample's orders were taken on, counted from today. */
const ORDERED = [-56, -50, -33, -12, -8, -7, -6] as const;
/** The number of the sample's order at `place`, from 1: numbers start again every year. */
export const orderNumber = (place: number): RegExp => {
  const years = ORDERED.slice(0, place).map((day) => inDays(day).slice(0, 4));
  const year = years.at(-1) ?? "";
  const count = years.filter((each) => each === year).length;
  return new RegExp(`SIP${year}${String(count).padStart(9, "0")}`);
};
