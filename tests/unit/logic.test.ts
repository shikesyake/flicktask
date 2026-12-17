import { describe, expect, it } from "vitest";
import { countByStatus, flickVelocity, mergeTasks, nextStamp, relativeTime, shouldCommit, swipeAction, visibleTasks, type Task } from "../../src/logic";

const t = (o: Partial<Task>): Task => ({ id: "x", text: "", status: "todo", deleted: false, createdAt: 1, updatedAt: 1, ...o });

describe("swipeAction", () => {
  it("moves forward on right and back on left, deleting past either end", () => {
    expect(swipeAction("todo", "right")).toEqual({ kind: "move", to: "doing" });
    expect(swipeAction("doing", "right")).toEqual({ kind: "move", to: "done" });
    expect(swipeAction("done", "right")).toEqual({ kind: "delete" });
    expect(swipeAction("done", "left")).toEqual({ kind: "move", to: "doing" });
    expect(swipeAction("doing", "left")).toEqual({ kind: "move", to: "todo" });
    expect(swipeAction("todo", "left")).toEqual({ kind: "delete" });
  });
});

describe("shouldCommit", () => {
  it("commits past 30% of the width", () => {
    expect(shouldCommit(120, 0, 400)).toBe(true);
    expect(shouldCommit(-120, 0, 400)).toBe(true);
    expect(shouldCommit(100, 0, 400)).toBe(false);
  });
  it("commits a fast flick in the same direction", () => {
    expect(shouldCommit(60, 900, 400)).toBe(true);
    expect(shouldCommit(60, -900, 400)).toBe(false);
    expect(shouldCommit(20, 2000, 400)).toBe(false);
  });
});

describe("flickVelocity", () => {
  it("measures px/s over the last 100 ms of the finger's own timestamps", () => {
    const samples = [0, 10, 20, 30, 40].map((t, i) => ({ x: i * 20, t: 1000 + t }));
    expect(flickVelocity(samples, 1045)).toBeCloseTo(2000);
  });
  it("is zero when the finger paused before lifting or barely moved", () => {
    const samples = [{ x: 0, t: 0 }, { x: 80, t: 20 }];
    expect(flickVelocity(samples, 200)).toBe(0);
    expect(flickVelocity([{ x: 0, t: 0 }], 1)).toBe(0);
  });
  it("ignores movement older than 100 ms", () => {
    const samples = [{ x: 0, t: 0 }, { x: 300, t: 50 }, { x: 300, t: 400 }, { x: 310, t: 410 }];
    expect(flickVelocity(samples, 412)).toBeCloseTo(1000);
  });
  it("handles events that share a timestamp", () => {
    expect(Number.isFinite(flickVelocity([{ x: 0, t: 5 }, { x: 90, t: 5 }], 5))).toBe(true);
  });
});

describe("visibleTasks", () => {
  it("filters by status, hides deleted, and sorts newest first", () => {
    const tasks = {
      a: t({ id: "a", createdAt: 1, updatedAt: 9 }),
      b: t({ id: "b", createdAt: 2, updatedAt: 2 }),
      c: t({ id: "c", status: "doing", updatedAt: 5 }),
      d: t({ id: "d", status: "doing", updatedAt: 7 }),
      e: t({ id: "e", deleted: true }),
    };
    expect(visibleTasks(tasks, "todo").map((x) => x.id)).toEqual(["b", "a"]);
    expect(visibleTasks(tasks, "doing").map((x) => x.id)).toEqual(["d", "c"]);
    expect(countByStatus(tasks)).toEqual({ todo: 2, doing: 2, done: 0 });
  });
});

describe("mergeTasks", () => {
  it("takes newer server rows, keeps newer or equal local rows", () => {
    const local = { a: t({ id: "a", text: "local", updatedAt: 5 }), b: t({ id: "b", text: "local", updatedAt: 5 }) };
    const { tasks, changed } = mergeTasks(local, [t({ id: "a", text: "server", updatedAt: 6 }), t({ id: "b", text: "server", updatedAt: 5 }), t({ id: "c", text: "new" })]);
    expect(changed).toBe(true);
    expect(tasks.a.text).toBe("server");
    expect(tasks.b.text).toBe("local");
    expect(tasks.c.text).toBe("new");
  });
  it("returns the same object when nothing changes", () => {
    const local = { a: t({ id: "a", updatedAt: 5 }) };
    expect(mergeTasks(local, [t({ id: "a", updatedAt: 4 })]).tasks).toBe(local);
  });
});

describe("helpers", () => {
  it("nextStamp always moves forward", () => {
    expect(nextStamp(undefined, 10)).toBe(10);
    expect(nextStamp(5, 10)).toBe(10);
    expect(nextStamp(20, 10)).toBe(21);
  });
  it("relativeTime reads naturally in Japanese", () => {
    const now = new Date(2026, 11, 17, 12).getTime();
    expect(relativeTime(now - 10_000, now)).toBe("たった今");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5分前");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3時間前");
    expect(relativeTime(now - 2 * 86_400_000, now)).toBe("2日前");
    expect(relativeTime(new Date(2026, 11, 1).getTime(), now)).toBe("12/1");
  });
});
