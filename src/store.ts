import { useSyncExternalStore } from "react";
import { api, ApiError, type User } from "./api";
import { mergeTasks, nextStamp, type Status, type Task } from "./logic";

/**
 * Local-first store. Every edit lands in memory and localStorage synchronously,
 * so the app opens and accepts memos instantly, online or not. Edits are queued
 * in `pending` and pushed to the Worker when a user is signed in.
 */
export type State = {
  tasks: Record<string, Task>;
  pending: string[];
  since: number;
  user: User | null;
  syncing: boolean;
  /** True once the first pull after sign-in has finished (or no pull is needed). */
  synced: boolean;
  offline: boolean;
};

const KEY = {
  tasks: "ft:v1:tasks",
  pending: "ft:v1:pending",
  since: "ft:v1:since",
  user: "ft:v1:user",
  draft: "ft:v1:draft",
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the in-memory copy still works */
  }
}

function load(): State {
  const user = read<User | null>(KEY.user, null);
  const tasks = read<Record<string, Task>>(KEY.tasks, {});
  return {
    tasks,
    pending: read<string[]>(KEY.pending, []),
    since: read<number>(KEY.since, 0),
    user,
    syncing: false,
    synced: !user || Object.keys(tasks).length > 0,
    offline: typeof navigator !== "undefined" && navigator.onLine === false,
  };
}

let state: State = load();
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  if (patch.tasks) write(KEY.tasks, state.tasks);
  if (patch.pending) write(KEY.pending, state.pending);
  if (patch.since !== undefined) write(KEY.since, state.since);
  if (patch.user !== undefined) write(KEY.user, state.user);
  for (const l of listeners) l();
}

export function getState(): State {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

// ---------- edits ----------

function commit(changed: Task[]) {
  const tasks = { ...state.tasks };
  for (const t of changed) tasks[t.id] = t;
  const pending = Array.from(new Set([...state.pending, ...changed.map((t) => t.id)]));
  set({ tasks, pending });
  scheduleSync();
}

export function addTasks(texts: string[]): Task[] {
  const now = Date.now();
  // Later items get older stamps so they list in the order they were given.
  const created = texts
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text, i) => ({
      id: crypto.randomUUID(),
      text: text.slice(0, 2000),
      status: "todo" as Status,
      deleted: false,
      createdAt: now - i,
      updatedAt: now - i,
    }));
  if (created.length) commit(created);
  return created;
}

function edit(id: string, patch: Partial<Pick<Task, "text" | "status" | "deleted">>) {
  const t = state.tasks[id];
  if (!t) return;
  commit([{ ...t, ...patch, updatedAt: nextStamp(t.updatedAt, Date.now()) }]);
}

export const setText = (id: string, text: string) => edit(id, { text: text.slice(0, 2000) });
export const setStatus = (id: string, status: Status) => edit(id, { status });
export const removeTask = (id: string) => edit(id, { deleted: true });
export const restoreTask = (id: string) => edit(id, { deleted: false });

export function getDraft(): string {
  return read<string>(KEY.draft, "");
}
export function saveDraft(text: string) {
  if (text) write(KEY.draft, text);
  else localStorage.removeItem(KEY.draft);
}

// ---------- sync ----------

let timer: ReturnType<typeof setTimeout> | undefined;
let rerun = false;

export function scheduleSync(delay = 400) {
  if (!state.user) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

export async function syncNow(): Promise<void> {
  if (!state.user) return;
  if (state.syncing) {
    rerun = true;
    return;
  }
  const sent = state.pending.map((id) => state.tasks[id]).filter((t): t is Task => Boolean(t)).slice(0, 500);
  set({ syncing: true });
  try {
    const res = await api.sync(state.since, sent);
    const { tasks } = mergeTasks(state.tasks, res.tasks);
    // Drop from the queue only what was sent and not edited again meanwhile.
    const done = new Set(sent.filter((t) => tasks[t.id]?.updatedAt === t.updatedAt).map((t) => t.id));
    const pending = state.pending.filter((id) => !done.has(id));
    set({ tasks, pending, since: res.now, synced: true, offline: false });
    if (pending.length) rerun = true;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      // Session ended. Keep the memos; they upload on the next sign-in.
      set({ user: null, synced: true });
    } else {
      set({ offline: true, synced: true });
    }
  } finally {
    set({ syncing: false });
    if (rerun) {
      rerun = false;
      scheduleSync(800);
    }
  }
}

// ---------- session ----------

export function signedIn(user: User) {
  // Everything on this device goes up to the account, then a full pull.
  set({ user, since: 0, pending: Object.keys(state.tasks), synced: Object.keys(state.tasks).length > 0 });
  void syncNow();
}

export async function signOut(deleteAccount = false) {
  try {
    if (deleteAccount) await api.deleteAccount();
    else await api.logout();
  } catch {
    /* offline: the local wipe below still signs this device out */
  }
  clearTimeout(timer);
  set({ user: null, tasks: {}, pending: [], since: 0, synced: true });
}

/** Confirms a remembered session in the background; the UI never waits for it. */
export async function verifySession() {
  if (!state.user) return;
  try {
    const { user } = await api.me();
    set({ user });
    void syncNow();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) set({ user: null, synced: true });
    else set({ offline: true, synced: true });
  }
}

export function startBackgroundSync() {
  const kick = () => {
    if (document.visibilityState === "visible") scheduleSync(50);
  };
  window.addEventListener("online", () => {
    set({ offline: false });
    kick();
  });
  window.addEventListener("offline", () => set({ offline: true }));
  document.addEventListener("visibilitychange", kick);
  window.addEventListener("focus", kick);
  setInterval(kick, 30_000);
}

/** Test hook: lets unit tests start from a clean slate. */
export function __reset(next?: Partial<State>) {
  clearTimeout(timer);
  state = { ...load(), ...next };
  for (const l of listeners) l();
}
