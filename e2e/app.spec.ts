import { expect, test, type Page } from "@playwright/test";
import { addMemo, card, count, devLogin, flick, flickCard, open, tab, settled, toast, waitSynced, watchErrors } from "./helpers";

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = watchErrors(page);
});

test.afterEach(async () => {
  expect(errors, "no errors in the console").toEqual([]);
});

function asUser(page: Page, email: string) {
  return page.addInitScript((e) => localStorage.setItem("ft:dev:email", e), email);
}

test.describe("opening the app", () => {
  test("paints a full-screen skeleton and a typeable memo field before JavaScript runs", async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route(/\/assets\/index-.*\.js$/, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });

    const skeleton = page.getByTestId("skeleton");
    await expect(skeleton).toBeVisible();
    const box = await skeleton.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.height).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(await page.locator(".sk-card").count()).toBeGreaterThanOrEqual(5);

    // The memo field is focused and accepts text while the app is still loading.
    await expect(page.locator("#memo")).toBeFocused();
    await page.keyboard.type("読み込み中に書いたメモ");

    release();
    await expect(page.getByTestId("app")).toBeVisible();
    await expect(page.getByTestId("skeleton")).toHaveCount(0);
    await expect(page.locator("#memo")).toHaveValue("読み込み中に書いたメモ");
    await expect(page.locator("#memo")).toBeFocused();

    await page.locator("#memo").press("Enter");
    await expect(card(page, "読み込み中に書いたメモ")).toBeVisible();
  });

  test("shows no tagline or marketing copy", async ({ page }) => {
    await open(page);
    const text = (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
    // Only the tab labels and counts are on an empty first screen.
    expect(text).toBe("未着手 0 進行中 0 完了 0");
  });
});

test.describe("memos", () => {
  test("Enter adds a memo to the top of 未着手, and the send button works too", async ({ page }) => {
    await open(page);
    await addMemo(page, "牛乳を買う");
    await addMemo(page, "歯医者の予約");
    await page.locator("#memo").fill("請求書を送る");
    await page.getByTestId("send").tap();

    await expect(page.getByTestId("task-text")).toHaveText(["請求書を送る", "歯医者の予約", "牛乳を買う"]);
    expect(await count(page, "todo")).toBe(3);
    await expect(page.locator("#memo")).toHaveValue("");
  });

  test("ignores blank input and Enter while an IME is composing", async ({ page }) => {
    await open(page);
    await page.locator("#memo").fill("   ");
    await page.locator("#memo").press("Enter");
    await page.locator("#memo").fill("にほんご");
    await page.locator("#memo").dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true });
    await expect(page.getByTestId("task")).toHaveCount(0);
    await expect(page.locator("#memo")).toHaveValue("にほんご");
  });

  test("keeps tasks and the unsent draft across a reload", async ({ page }) => {
    await open(page);
    await addMemo(page, "残るタスク");
    await page.locator("#memo").fill("書きかけ");
    await page.reload();
    await expect(card(page, "残るタスク")).toBeVisible();
    await expect(page.locator("#memo")).toHaveValue("書きかけ");
  });
});

test.describe("flick to change status", () => {
  test("right flick moves 未着手 → 進行中 → 完了", async ({ page }) => {
    await open(page);
    await addMemo(page, "資料をまとめる");

    await flickCard(page, "資料をまとめる", "right");
    expect(await count(page, "todo")).toBe(0);
    expect(await count(page, "doing")).toBe(1);
    await expect(toast(page)).toContainText("進行中へ移動");

    await tab(page, "doing");
    await expect(card(page, "資料をまとめる")).toHaveAttribute("data-status", "doing");
    await flickCard(page, "資料をまとめる", "right");
    expect(await count(page, "done")).toBe(1);

    await tab(page, "done");
    await expect(card(page, "資料をまとめる")).toHaveAttribute("data-status", "done");
  });

  test("left flick moves back, and past 未着手 deletes with undo", async ({ page }) => {
    await open(page);
    await addMemo(page, "戻すタスク");
    await flickCard(page, "戻すタスク", "right");
    await tab(page, "doing");
    await flickCard(page, "戻すタスク", "left");
    expect(await count(page, "todo")).toBe(1);

    await tab(page, "todo");
    await flickCard(page, "戻すタスク", "left");
    await expect(toast(page)).toContainText("削除しました");
    expect(await count(page, "todo")).toBe(0);

    await toast(page).getByTestId("undo").tap();
    await expect(card(page, "戻すタスク")).toBeVisible();
    expect(await count(page, "todo")).toBe(1);
  });

  test("flicking a done task right deletes it", async ({ page }) => {
    await open(page);
    await addMemo(page, "完了済み");
    await flickCard(page, "完了済み", "right");
    await tab(page, "doing");
    await flickCard(page, "完了済み", "right");
    await tab(page, "done");
    await flickCard(page, "完了済み", "right");
    await expect(toast(page)).toContainText("削除しました");
    expect(await count(page, "done")).toBe(0);
  });

  test("undo from the toast reverts a status change", async ({ page }) => {
    await open(page);
    await addMemo(page, "取り消す");
    await flickCard(page, "取り消す", "right");
    await toast(page).getByTestId("undo").tap();
    await expect(card(page, "取り消す")).toBeVisible();
    expect(await count(page, "doing")).toBe(0);
  });

  test("a short drag springs back without changing anything", async ({ page }) => {
    await open(page);
    await addMemo(page, "動かない");
    const c = card(page, "動かない");
    await flick(page, c.locator(".task-card"), 40, { steps: 6, stepMs: 40 });
    await expect(c).toHaveAttribute("data-status", "todo");
    // Springs back to (almost exactly) where it started.
    await expect
      .poll(() => c.locator(".task-card").evaluate((el) => Math.abs(new DOMMatrix(getComputedStyle(el).transform).m41)))
      .toBeLessThan(0.5);
    await expect(page.getByTestId("task-sheet")).toHaveCount(0);
  });

  test("a fast short flick commits", async ({ page }) => {
    await open(page);
    await addMemo(page, "素早く");
    const c = card(page, "素早く");
    const box = await c.boundingBox();
    // ~22% of the width but very fast: velocity decides.
    await flick(page, c.locator(".task-card"), box!.width * 0.22, { steps: 4, burst: true });
    await expect(c).toHaveCount(0);
    expect(await count(page, "doing")).toBe(1);
  });

  test("vertical scrolling over cards does not trigger a flick", async ({ page }) => {
    await open(page);
    for (let i = 0; i < 12; i++) await addMemo(page, `スクロール${i}`);
    const target = card(page, "スクロール6").locator(".task-card");
    const box = (await target.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y0 = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0 }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + i * 3, y: y0 - i * 30 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    expect(await count(page, "todo")).toBe(12);
    expect(await count(page, "doing")).toBe(0);
  });
});

test.describe("task sheet", () => {
  test("tap opens the sheet to edit text, change status and delete", async ({ page }) => {
    await open(page);
    await addMemo(page, "編集前");
    await card(page, "編集前").locator(".task-card").tap();
    const sheet = page.getByTestId("task-sheet");
    await expect(sheet).toBeVisible();

    await sheet.getByTestId("task-edit").fill("編集後");
    await sheet.getByTestId("set-doing").tap();
    await expect(sheet.getByTestId("set-doing")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);

    await tab(page, "doing");
    await expect(card(page, "編集後")).toBeVisible();

    await card(page, "編集後").locator(".task-card").tap();
    await page.getByTestId("delete").tap();
    await expect(page.getByTestId("task-sheet")).toHaveCount(0);
    expect(await count(page, "doing")).toBe(0);
    await toast(page).getByTestId("undo").tap();
    expect(await count(page, "doing")).toBe(1);
  });

  test("the sheet closes when dragged down by its handle", async ({ page }) => {
    await open(page);
    await addMemo(page, "引き下ろす");
    await card(page, "引き下ろす").locator(".task-card").tap();
    const handle = page.locator(".sheet-handle");
    await expect(handle).toBeVisible();
    await settled(page.getByTestId("task-sheet"));
    const box = (await handle.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + i * 30 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByTestId("task-sheet")).toHaveCount(0);
  });
});

test("a very quick swipe down on the handle closes the sheet", async ({ page }) => {
  await open(page);
  await addMemo(page, "素早く閉じる");
  await card(page, "素早く閉じる").locator(".task-card").tap();
  const sheet = page.getByTestId("task-sheet");
  await settled(sheet);
  const box = (await page.locator(".sheet-handle").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  page.on("console", (m) => console.log("DBG page:", m.text()));
  console.log("DBG box", JSON.stringify(box), "hit", await page.evaluate(([px, py]) => { const el = document.elementFromPoint(px, py); return el ? `${el.tagName}.${el.className}` : "none"; }, [x, y]));
  await page.evaluate(() => {
    for (const t of ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart", "touchend", "touchcancel"]) window.addEventListener(t, (e) => console.log(t, Math.round((e as PointerEvent).clientY ?? -1), Math.round(e.timeStamp), (e.target as Element).className), true);
  });
  const cdp = await page.context().newCDPSession(page);
  // Down, three moves and up, all within ~40 ms: faster than one animation frame on slow machines.
  const t0 = Date.now() / 1000;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }], timestamp: t0 });
  for (let i = 1; i <= 3; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + i * 25 }], timestamp: t0 + i * 0.01 });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: t0 + 0.035 });
  await page.waitForTimeout(500);
  console.log("DBG after", await sheet.count(), "now", await page.evaluate(() => Math.round(performance.now())), "t0", t0);
  await expect(sheet).toHaveCount(0);
});

test.describe("account, sync and AI", () => {
  test("AI asks for sign-in when signed out", async ({ page }) => {
    await open(page);
    await page.locator("#memo").fill("牛乳、卵");
    await page.getByTestId("ai-split").tap();
    const sheet = page.getByTestId("account-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("AI機能はログインすると使えます");
    await expect(page.locator("#memo")).toHaveValue("牛乳、卵");
  });

  test("signed in: AI splits a memo into tasks and breaks a task down", async ({ page }) => {
    await asUser(page, `ai-${Date.now()}@example.com`);
    await open(page);
    await devLogin(page);

    await page.locator("#memo").fill("牛乳を買う、銀行に行く\n部屋の掃除");
    await page.getByTestId("ai-split").tap();
    await expect(page.getByTestId("task-text")).toHaveText(["牛乳を買う", "銀行に行く", "部屋の掃除"]);
    await expect(page.locator("#memo")).toHaveValue("");

    await card(page, "部屋の掃除").locator(".task-card").tap();
    await page.getByTestId("ai-breakdown").tap();
    await expect(page.getByTestId("task-sheet")).toHaveCount(0);
    await expect(card(page, "部屋の掃除の準備")).toBeVisible();
    expect(await count(page, "todo")).toBe(6);
  });

  test("memos written before sign-in upload, and appear on a second device", async ({ page, browser }) => {
    const email = `sync-${Date.now()}@example.com`;
    await asUser(page, email);
    await open(page);
    await addMemo(page, "オフラインで書いた");
    await devLogin(page);
    await addMemo(page, "ログイン後に書いた");
    await flickCard(page, "ログイン後に書いた", "right");
    await waitSynced(page);

    const other = await browser.newContext({ ...test.info().project.use });
    const page2 = await other.newPage();
    await page2.addInitScript((e) => localStorage.setItem("ft:dev:email", e), email);
    await open(page2);
    await devLogin(page2);
    await expect(card(page2, "オフラインで書いた")).toBeVisible();
    expect(await count(page2, "doing")).toBe(1);

    // An edit on the second device reaches the first.
    await flickCard(page2, "オフラインで書いた", "right");
    await waitSynced(page2);
    await page.reload();
    await expect.poll(() => count(page, "doing")).toBe(2);
    await other.close();
  });

  test("sign-out clears this device", async ({ page }) => {
    await asUser(page, `out-${Date.now()}@example.com`);
    await open(page);
    await devLogin(page);
    await addMemo(page, "消える");
    await waitSynced(page);
    await page.getByTestId("account").click();
    await expect(page.getByTestId("sync-state")).toHaveText("同期済み");
    await page.getByTestId("logout").tap();
    await expect(page.getByTestId("task")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("ft:v1:user"))).toBe("null");
  });

  test("works offline after the first visit", async ({ page, context }) => {
    await open(page);
    // The first visit installs the worker, which caches the whole app.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId("app")).toBeVisible();
    await addMemo(page, "電波なし");
    await expect(card(page, "電波なし")).toBeVisible();
    // Flicking needs code that loads lazily; it must have been cached too.
    await flickCard(page, "電波なし", "right");
    expect(await count(page, "doing")).toBe(1);
    await context.setOffline(false);
    // The browser itself logs the failed /api/config request while offline; that is expected.
    errors = errors.filter((e) => !e.includes("ERR_INTERNET_DISCONNECTED"));
  });
});

test("@desktop keyboard: arrows flick the focused card, Enter opens it", async ({ page }) => {
  await open(page);
  await addMemo(page, "キーボード");
  await card(page, "キーボード").locator(".task-card").focus();
  await page.keyboard.press("ArrowRight");
  await expect(card(page, "キーボード")).toHaveCount(0);
  expect(await count(page, "doing")).toBe(1);
  await tab(page, "doing");
  await card(page, "キーボード").locator(".task-card").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("task-sheet")).toBeVisible();
});
