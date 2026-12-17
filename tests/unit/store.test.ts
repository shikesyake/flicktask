import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as store from "../../src/store";

const user = { id: "u1", email: "u@example.com", name: "U", picture: "" };

function mockFetch(handler: (path: string, body: unknown) => { status?: number; json: unknown }) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const { status = 200, json } = handler(path, body);
    return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  localStorage.clear();
  store.__reset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("local-first edits", () => {
  it("adds, edits, moves, deletes and restores, persisting each step", () => {
    const [a] = store.addTasks(["  牛乳  "]);
    expect(a.text).toBe("牛乳");
    expect(JSON.parse(localStorage.getItem("ft:v1:tasks")!)[a.id].text).toBe("牛乳");

    store.setStatus(a.id, "doing");
    store.setText(a.id, "牛乳2本");
    store.removeTask(a.id);
    expect(store.getState().tasks[a.id]).toMatchObject({ status: "doing", text: "牛乳2本", deleted: true });
    store.restoreTask(a.id);
    expect(store.getState().tasks[a.id].deleted).toBe(false);
    expect(store.getState().pending).toEqual([a.id]);
  });

  it("keeps the given order when adding several at once", () => {
    store.addTasks(["1", "2", "3"]);
    const sorted = Object.values(store.getState().tasks).sort((x, y) => y.createdAt - x.createdAt);
    expect(sorted.map((t) => t.text)).toEqual(["1", "2", "3"]);
  });

  it("ignores blank memos", () => {
    expect(store.addTasks(["", "   "])).toEqual([]);
    expect(store.getState().pending).toEqual([]);
  });

  it("survives a reload from localStorage", () => {
    const [a] = store.addTasks(["残る"]);
    store.__reset();
    expect(store.getState().tasks[a.id].text).toBe("残る");
  });
});

describe("sync", () => {
  it("pushes pending edits, merges the answer, and clears the queue", async () => {
    store.__reset({ user });
    const [a] = store.addTasks(["送る"]);
    const remote = { id: "11111111-1111-4111-8111-111111111111", text: "他の端末", status: "done", deleted: false, createdAt: 1, updatedAt: 1 };
    const fetch = mockFetch((path, body) => {
      expect(path).toBe("/api/sync");
      expect((body as { changes: { id: string }[] }).changes.map((c) => c.id)).toEqual([a.id]);
      return { json: { now: 1234, tasks: [remote] } };
    });
    await store.syncNow();
    expect(fetch).toHaveBeenCalledTimes(1);
    const s = store.getState();
    expect(s.pending).toEqual([]);
    expect(s.since).toBe(1234);
    expect(s.tasks[remote.id].text).toBe("他の端末");
  });

  it("keeps an edit queued when it changed while the request was in flight", async () => {
    store.__reset({ user });
    const [a] = store.addTasks(["v1"]);
    mockFetch(() => {
      store.setText(a.id, "v2");
      return { json: { now: 1, tasks: [] } };
    });
    await store.syncNow();
    expect(store.getState().pending).toEqual([a.id]);
    expect(store.getState().tasks[a.id].text).toBe("v2");
  });

  it("signs out locally on 401 but keeps the memos", async () => {
    store.__reset({ user });
    store.addTasks(["残す"]);
    mockFetch(() => ({ status: 401, json: { error: "unauthorized" } }));
    await store.syncNow();
    expect(store.getState().user).toBeNull();
    expect(Object.keys(store.getState().tasks)).toHaveLength(1);
  });

  it("marks offline on network errors and retries later", async () => {
    store.__reset({ user });
    store.addTasks(["後で"]);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await store.syncNow();
    expect(store.getState().offline).toBe(true);
    expect(store.getState().pending).toHaveLength(1);
  });

  it("uploads everything on sign-in, and wipes the device on sign-out", async () => {
    store.addTasks(["a", "b"]);
    const fetch = mockFetch((path) => (path === "/api/sync" ? { json: { now: 5, tasks: [] } } : { json: { ok: true } }));
    store.signedIn(user);
    expect(store.getState().pending).toHaveLength(2);
    await vi.waitFor(() => expect(store.getState().pending).toHaveLength(0));
    await store.signOut();
    expect(fetch).toHaveBeenCalledWith("/api/auth/logout", expect.anything());
    expect(store.getState()).toMatchObject({ user: null, tasks: {}, pending: [], since: 0 });
  });
});
