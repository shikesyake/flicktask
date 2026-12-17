export type Status = "todo" | "doing" | "done";

export type Task = {
  id: string;
  text: string;
  status: Status;
  deleted: boolean;
  createdAt: number;
  updatedAt: number;
};

export const STATUSES: Status[] = ["todo", "doing", "done"];

export const STATUS_LABEL: Record<Status, string> = {
  todo: "未着手",
  doing: "進行中",
  done: "完了",
};

export type SwipeDirection = "left" | "right";
export type SwipeAction = { kind: "move"; to: Status } | { kind: "delete" };

/**
 * Flick right moves a task forward (未着手 → 進行中 → 完了), flick left moves it back.
 * Flicking past either end of the chain deletes it (with undo).
 */
export function swipeAction(status: Status, direction: SwipeDirection): SwipeAction {
  const i = STATUSES.indexOf(status) + (direction === "right" ? 1 : -1);
  return i < 0 || i >= STATUSES.length ? { kind: "delete" } : { kind: "move", to: STATUSES[i] };
}

export function swipeLabel(action: SwipeAction): string {
  return action.kind === "delete" ? "削除" : STATUS_LABEL[action.to];
}

/** Fraction of the card width past which a release commits the flick. */
export const COMMIT_RATIO = 0.3;

/** A release commits when dragged far enough, or flicked fast in the drag's direction. */
export function shouldCommit(offset: number, velocity: number, width: number): boolean {
  if (Math.abs(offset) >= width * COMMIT_RATIO) return true;
  return Math.abs(velocity) > 550 && Math.abs(offset) > 36 && Math.sign(velocity) === Math.sign(offset);
}

export type PointerSample = { x: number; t: number };

/**
 * Release velocity in px/s from the finger's own event timestamps, measured
 * over the last 100 ms. A finger that paused before lifting has no velocity.
 */
export function flickVelocity(samples: PointerSample[], releaseAt: number): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (releaseAt - last.t > 100) return 0;
  let first = samples[samples.length - 2];
  for (let i = samples.length - 2; i >= 0 && last.t - samples[i].t <= 100; i--) first = samples[i];
  const dt = Math.max(last.t - first.t, 8);
  return ((last.x - first.x) / dt) * 1000;
}

export function visibleTasks(tasks: Record<string, Task>, status: Status): Task[] {
  const list = Object.values(tasks).filter((t) => !t.deleted && t.status === status);
  // New memos on top; moved tasks on top of where they landed.
  return status === "todo"
    ? list.sort((a, b) => b.createdAt - a.createdAt || b.updatedAt - a.updatedAt)
    : list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function countByStatus(tasks: Record<string, Task>): Record<Status, number> {
  const counts: Record<Status, number> = { todo: 0, doing: 0, done: 0 };
  for (const t of Object.values(tasks)) if (!t.deleted) counts[t.status]++;
  return counts;
}

/** Merges server rows into local state. The newer edit wins; ties keep the local copy. */
export function mergeTasks(local: Record<string, Task>, incoming: Task[]): { tasks: Record<string, Task>; changed: boolean } {
  let changed = false;
  const next = { ...local };
  for (const t of incoming) {
    const mine = next[t.id];
    if (!mine || t.updatedAt > mine.updatedAt) {
      next[t.id] = t;
      changed = true;
    }
  }
  return { tasks: changed ? next : local, changed };
}

/** Edit time that is always later than the previous one, even if the clock went backwards. */
export function nextStamp(prev: number | undefined, now: number): number {
  return prev !== undefined && prev >= now ? prev + 1 : now;
}

export function relativeTime(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "たった今";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}分前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}時間前`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}日前`;
  const date = new Date(ms);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export function normalizeMemo(text: string): string {
  return text.replace(/\s+$/g, "").replace(/^\s+/g, "").slice(0, 2000);
}
