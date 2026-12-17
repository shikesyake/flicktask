import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { api, login, sync, task } from "./helpers";

describe("config and session", () => {
  it("exposes the Google client id and the dev-login flag", async () => {
    const res = await api("/config");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ googleClientId: "test-client.apps.googleusercontent.com", devLogin: true });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers 401 without a session", async () => {
    expect((await api("/me")).status).toBe(401);
    expect((await api("/sync", { method: "POST", json: { since: 0, changes: [] } })).status).toBe(401);
  });

  it("signs in, reports the user, and signs out", async () => {
    const session = await login("me@example.com");
    const me = await api("/me", { session });
    expect(me.status).toBe(200);
    expect(((await me.json()) as { user: { email: string } }).user.email).toBe("me@example.com");

    const out = await api("/auth/logout", { method: "POST", session, json: {} });
    expect(out.status).toBe(200);
    expect(out.headers.get("Set-Cookie")).toMatch(/ft_session=;/);
    expect((await api("/me", { session })).status).toBe(401);
  });

  it("sets an HttpOnly, Secure, SameSite=Lax cookie over https", async () => {
    const res = await api("/auth/dev", { method: "POST", json: { email: "c@example.com" } });
    const cookie = res.headers.get("Set-Cookie") ?? "";
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("stores only a hash of the session token", async () => {
    const session = await login("hash@example.com");
    const token = session.cookie.split("=")[1];
    const row = await env.DB.prepare("SELECT token_hash FROM sessions WHERE token_hash = ?1").bind(token).first();
    expect(row).toBeNull();
  });

  it("refuses dev login when DEV_LOGIN is off", async () => {
    const original = env.DEV_LOGIN;
    // The binding is read per request, so flipping it here is enough.
    (env as { DEV_LOGIN?: string }).DEV_LOGIN = "0";
    try {
      const { default: worker } = await import("../../worker/index");
      const res = await worker.fetch(
        new Request("https://flicktask.test/api/auth/dev", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }),
        { ...env, DEV_LOGIN: "0" },
      );
      expect(res.status).toBe(404);
    } finally {
      (env as { DEV_LOGIN?: string }).DEV_LOGIN = original;
    }
  });

  it("rejects a bad Google credential", async () => {
    const res = await api("/auth/google", { method: "POST", json: { credential: "not-a-jwt" } });
    expect(res.status).toBe(401);
    expect((await api("/auth/google", { method: "POST", json: {} })).status).toBe(400);
  });
});

describe("csrf guard", () => {
  it("rejects non-JSON writes", async () => {
    const session = await login();
    const res = await api("/sync", { method: "POST", session, body: "since=0", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    expect(res.status).toBe(415);
  });

  it("rejects cross-origin and cross-site writes", async () => {
    const session = await login();
    const a = await api("/sync", { method: "POST", session, json: { since: 0 }, headers: { Origin: "https://evil.example" } });
    expect(a.status).toBe(403);
    const b = await api("/sync", { method: "POST", session, json: { since: 0 }, headers: { "Sec-Fetch-Site": "cross-site" } });
    expect(b.status).toBe(403);
    const ok = await api("/sync", { method: "POST", session, json: { since: 0 }, headers: { Origin: "https://flicktask.test", "Sec-Fetch-Site": "same-origin" } });
    expect(ok.status).toBe(200);
  });
});

describe("sync", () => {
  it("stores tasks and returns them on a full pull", async () => {
    const session = await login("sync1@example.com");
    const t1 = task({ text: "牛乳を買う" });
    const t2 = task({ text: "請求書", status: "doing" });
    const first = await sync(session, [t1, t2]);
    expect(first.status).toBe(200);
    const pull = await sync(session);
    expect(pull.body.tasks.map((t) => t.text).sort()).toEqual(["牛乳を買う", "請求書"].sort());
    expect(pull.body.tasks.find((t) => t.id === t2.id)?.status).toBe("doing");
  });

  it("keeps the newest edit (last write wins)", async () => {
    const session = await login("lww@example.com");
    const base = task({ text: "v1", updatedAt: 1_000 });
    await sync(session, [base]);
    await sync(session, [{ ...base, text: "v3", status: "done", updatedAt: 3_000 }]);
    await sync(session, [{ ...base, text: "v2 (stale)", updatedAt: 2_000 }]);
    const pull = await sync(session);
    const row = pull.body.tasks.find((t) => t.id === base.id);
    expect(row).toMatchObject({ text: "v3", status: "done", updatedAt: 3_000 });
  });

  it("sends deletions as tombstones on incremental pulls and hides them on full pulls", async () => {
    const session = await login("tomb@example.com");
    const t = task({ updatedAt: 1_000 });
    const first = await sync(session, [t]);
    await sync(session, [{ ...t, deleted: true, updatedAt: 2_000 }]);
    const incremental = await sync(session, [], first.body.now);
    expect(incremental.body.tasks.find((x) => x.id === t.id)?.deleted).toBe(true);
    const full = await sync(session);
    expect(full.body.tasks.find((x) => x.id === t.id)).toBeUndefined();
  });

  it("only returns rows changed since the cursor", async () => {
    const session = await login("since@example.com");
    const old = task({ text: "old" });
    await sync(session, [old]);
    const cursor = Date.now() + 10_000; // later than anything written so far
    const fresh = await sync(session, [], cursor);
    expect(fresh.body.tasks).toEqual([]);
  });

  it("isolates users, even when a task id collides", async () => {
    const alice = await login("alice@example.com");
    const bob = await login("bob@example.com");
    const secret = task({ text: "alice only", updatedAt: 1_000 });
    await sync(alice, [secret]);

    expect((await sync(bob)).body.tasks).toEqual([]);
    await sync(bob, [{ ...secret, text: "hijacked", updatedAt: 9_000 }]);

    const alicePull = await sync(alice);
    expect(alicePull.body.tasks.find((t) => t.id === secret.id)?.text).toBe("alice only");
    expect((await sync(bob)).body.tasks).toEqual([]);
  });

  it("validates input", async () => {
    const session = await login("valid@example.com");
    expect((await sync(session, [task({ id: "nope" })])).status).toBe(400);
    expect((await sync(session, [task({ text: "x".repeat(2001) })])).status).toBe(400);
    expect((await sync(session, [task({ status: "archived" })])).status).toBe(400);
    expect((await sync(session, [task({ updatedAt: Date.now() + 3 * 86_400_000 })])).status).toBe(400);
    expect((await sync(session, Array.from({ length: 501 }, () => task()))).status).toBe(400);
    const bad = await api("/sync", { method: "POST", session, json: "[]" });
    expect(bad.status).toBe(400);
  });
});

describe("ai", () => {
  it("needs a session", async () => {
    expect((await api("/ai/tasks", { method: "POST", json: { text: "a" } })).status).toBe(401);
  });

  it("splits a memo and breaks a task down", async () => {
    const session = await login("ai@example.com");
    const split = await api("/ai/tasks", { method: "POST", session, json: { text: "牛乳を買う、銀行に行く\n部屋の掃除" } });
    expect(split.status).toBe(200);
    expect(((await split.json()) as { tasks: string[] }).tasks).toEqual(["牛乳を買う", "銀行に行く", "部屋の掃除"]);

    const breakdown = await api("/ai/tasks", { method: "POST", session, json: { text: "引っ越し", mode: "breakdown" } });
    expect(((await breakdown.json()) as { tasks: string[] }).tasks).toHaveLength(3);
  });

  it("rejects empty or huge input", async () => {
    const session = await login("ai2@example.com");
    expect((await api("/ai/tasks", { method: "POST", session, json: { text: "   " } })).status).toBe(400);
    expect((await api("/ai/tasks", { method: "POST", session, json: { text: "x".repeat(4001) } })).status).toBe(400);
  });

  it("enforces the daily limit per user", async () => {
    const session = await login("limit@example.com");
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push((await api("/ai/tasks", { method: "POST", session, json: { text: "a" } })).status);
    }
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
    const other = await login("limit2@example.com");
    expect((await api("/ai/tasks", { method: "POST", session: other, json: { text: "a" } })).status).toBe(200);
  });
});

describe("account deletion", () => {
  it("removes the user, sessions and tasks", async () => {
    const session = await login("gone@example.com");
    await sync(session, [task()]);
    const res = await api("/account/delete", { method: "POST", session, json: {} });
    expect(res.status).toBe(200);
    expect((await api("/me", { session })).status).toBe(401);
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM tasks t JOIN users u ON u.id = t.user_id WHERE u.email = 'gone@example.com'",
    ).first<{ n: number }>();
    expect(count?.n).toBe(0);
  });
});

it("answers unknown API routes with JSON 404", async () => {
  const res = await api("/nope");
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "not_found" });
});
