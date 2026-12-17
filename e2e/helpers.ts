import { expect, type Locator, type Page } from "@playwright/test";

/** Collects page errors so every test can assert the console stayed clean. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export async function open(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("app")).toBeVisible();
}

export async function addMemo(page: Page, text: string) {
  const memo = page.locator("#memo");
  await memo.fill(text);
  await memo.press("Enter");
  await expect(memo).toHaveValue("");
}

export function card(page: Page, text: string): Locator {
  return page.getByTestId("task").filter({ has: page.getByTestId("task-text").getByText(text, { exact: true }) });
}

export async function count(page: Page, status: "todo" | "doing" | "done") {
  return Number(await page.getByTestId(`count-${status}`).getAttribute("data-count"));
}

/**
 * A real finger flick: touchStart → several touchMoves → touchEnd, sent through
 * the Chrome DevTools Protocol so the app receives genuine touch/pointer events.
 */
export async function flick(page: Page, target: Locator, dx: number, opts: { steps?: number; stepMs?: number; burst?: boolean } = {}) {
  const { steps = 8, stepMs = 12, burst = false } = opts;
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("card not visible");
  const x0 = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
  if (burst) {
    // A quick flick: the moves and the release arrive together, as from a fast finger.
    const sent = [];
    for (let i = 1; i <= steps; i++) {
      sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (dx * i) / steps, y }] }));
    }
    sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }));
    await Promise.all(sent);
    await cdp.detach();
    return;
  }
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (dx * i) / steps, y }] });
    await page.waitForTimeout(stepMs);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** Flick a card by its text and wait for the fly-out to finish. */
export async function flickCard(page: Page, text: string, direction: "left" | "right") {
  const c = card(page, text);
  await expect(c).toBeVisible();
  const box = await c.boundingBox();
  await flick(page, c.locator(".task-card"), (direction === "right" ? 1 : -1) * box!.width * 0.6);
  await expect(c).toHaveCount(0);
}

export async function tab(page: Page, status: "todo" | "doing" | "done") {
  await page.getByTestId(`tab-${status}`).click();
  await expect(page.getByTestId(`tab-${status}`)).toHaveAttribute("aria-selected", "true");
}

export async function devLogin(page: Page) {
  await page.getByTestId("account").click();
  await page.getByTestId("dev-login").click();
  await expect(page.getByTestId("account-sheet")).toHaveCount(0);
}

export async function waitSynced(page: Page) {
  await expect
    .poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem("ft:v1:pending") ?? "[]").length), { timeout: 8_000 })
    .toBe(0);
}

/** The current toast (an outgoing one may still be animating out, marked inert). */
export function toast(page: Page): Locator {
  return page.locator('[data-testid="toast"]:not([inert])');
}

/** Waits until an animating element stops moving. */
export async function settled(locator: Locator) {
  let last = "";
  await expect
    .poll(async () => {
      const box = JSON.stringify(await locator.boundingBox());
      const same = box === last;
      last = box;
      return same;
    }, { intervals: [100] })
    .toBe(true);
}
