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
  const touch = (type: string, x?: number, timestamp?: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: x === undefined ? [] : [{ x, y }],
      ...(timestamp === undefined ? {} : { timestamp }),
    });

  if (burst) {
    // A quick flick: events stamped 10 ms apart, as a fast finger produces them,
    // however slowly this machine happens to deliver them.
    const t0 = Date.now() / 1000;
    await touch("touchStart", x0, t0);
    for (let i = 1; i <= steps; i++) await touch("touchMove", x0 + (dx * i) / steps, t0 + i * 0.01);
    await touch("touchEnd", undefined, t0 + steps * 0.01 + 0.004);
  } else {
    await touch("touchStart", x0);
    for (let i = 1; i <= steps; i++) {
      await touch("touchMove", x0 + (dx * i) / steps);
      await page.waitForTimeout(stepMs);
    }
    await touch("touchEnd");
  }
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

/** Waits until a sheet has finished sliding up: no transform left and its position steady. */
export async function sheetOpen(page: Page, testId: string) {
  const sheet = page.getByTestId(testId);
  await expect(sheet).toBeVisible();
  let last = "";
  await expect
    .poll(
      async () => {
        const state = await sheet.evaluate((el) => {
          const m = new DOMMatrix(getComputedStyle(el).transform);
          const r = el.getBoundingClientRect();
          return { ty: Math.round(m.m42), bottom: Math.round(r.bottom), h: window.innerHeight };
        });
        const key = JSON.stringify(state);
        const steady = key === last && state.ty === 0 && state.bottom <= state.h;
        last = key;
        return steady;
      },
      { intervals: [50, 100, 100, 200] },
    )
    .toBe(true);
}
