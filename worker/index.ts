import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { generateTasks, mockTasks, type AiMode } from "./ai";
import { randomToken, sha256Hex, verifyGoogleIdToken, type GoogleProfile } from "./auth";
import type { AppEnv, User, Vars } from "./env";
import { parseSyncRequest, type TaskRow } from "./validate";

const SESSION_COOKIE = "ft_session";
const SESSION_TTL_MS = 60 * 24 * 60 * 60 * 1000;
/** Rows changed this long before `now` are sent again, so a write that commits late is never missed. */
const SYNC_OVERLAP_MS = 5_000;

type HonoEnv = { Bindings: AppEnv; Variables: Vars };
type Ctx = Context<HonoEnv>;

const app = new Hono<HonoEnv>().basePath("/api");

app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});

app.use("*", bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: "too_large" }, 413) }));

/**
 * CSRF guard for state-changing requests: JSON only (a cross-site page cannot send
 * application/json without a CORS preflight, which we never grant), and when the
 * browser tells us the origin it must be our own.
 */
app.use("*", async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD" || c.req.method === "OPTIONS") return next();
  const type = c.req.header("Content-Type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) return c.json({ error: "json_required" }, 415);
  const site = c.req.header("Sec-Fetch-Site");
  if (site && site !== "same-origin" && site !== "none") return c.json({ error: "cross_site" }, 403);
  const origin = c.req.header("Origin");
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: "bad_origin" }, 403);
  return next();
});

/** Resolves the session cookie to a user, if any. */
app.use("*", async (c, next) => {
  c.set("user", null);
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const hash = await sha256Hex(token);
    const row = await c.env.DB.prepare(
      `SELECT u.id, u.email, u.name, u.picture FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
    )
      .bind(hash, Date.now())
      .first<User>();
    if (row) c.set("user", row);
  }
  return next();
});

function requireUser(c: Ctx): User | Response {
  const user = c.get("user");
  return user ?? c.json({ error: "unauthorized" }, 401);
}

app.get("/config", (c) =>
  c.json({ googleClientId: c.env.GOOGLE_CLIENT_ID || null, devLogin: c.env.DEV_LOGIN === "1" }),
);

app.get("/me", (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  return c.json({ user });
});

async function startSession(c: Ctx, profile: GoogleProfile): Promise<User> {
  const now = Date.now();
  const user = await c.env.DB.prepare(
    `INSERT INTO users (id, sub, email, name, picture, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture
     RETURNING id, email, name, picture`,
  )
    .bind(crypto.randomUUID(), profile.sub, profile.email, profile.name, profile.picture, now)
    .first<User>();
  if (!user) throw new Error("could not create user");

  const token = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1 AND expires_at <= ?2").bind(user.id, now),
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)").bind(
      await sha256Hex(token),
      user.id,
      now,
      now + SESSION_TTL_MS,
    ),
  ]);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return user;
}

app.post("/auth/google", async (c) => {
  const body = await c.req.json<{ credential?: unknown }>().catch(() => ({}) as { credential?: unknown });
  if (typeof body.credential !== "string" || body.credential.length > 8192) {
    return c.json({ error: "bad_request" }, 400);
  }
  if (!c.env.GOOGLE_CLIENT_ID) return c.json({ error: "google_not_configured" }, 503);
  let profile: GoogleProfile;
  try {
    profile = await verifyGoogleIdToken(body.credential, c.env.GOOGLE_CLIENT_ID);
  } catch {
    return c.json({ error: "invalid_token" }, 401);
  }
  const user = await startSession(c, profile);
  return c.json({ user });
});

/** Test-only sign-in. Exists only when DEV_LOGIN=1, which is never set in production. */
app.post("/auth/dev", async (c) => {
  if (c.env.DEV_LOGIN !== "1") return c.json({ error: "not_found" }, 404);
  const body = await c.req.json<{ email?: string; name?: string }>().catch(() => ({}) as { email?: string; name?: string });
  const email = typeof body.email === "string" && body.email ? body.email.slice(0, 200) : "dev@example.com";
  const user = await startSession(c, { sub: `dev:${email}`, email, name: body.name ?? "Dev", picture: "" });
  return c.json({ user });
});

app.post("/auth/logout", async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await sha256Hex(token)).run();
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.json({ ok: true });
});

app.post("/account/delete", async (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM tasks WHERE user_id = ?1").bind(user.id),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1").bind(user.id),
    c.env.DB.prepare("DELETE FROM ai_usage WHERE user_id = ?1").bind(user.id),
    c.env.DB.prepare("DELETE FROM users WHERE id = ?1").bind(user.id),
  ]);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.json({ ok: true });
});

/**
 * Two-way sync. The client sends tasks it changed since its last sync; each is
 * applied only if it is newer than the stored copy (last write wins, by the
 * client's edit time). The answer holds every row of this user that changed on
 * the server since `since` (all live rows when `since` is 0), and the `now` to
 * send next time.
 */
app.post("/sync", async (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  const parsed = parseSyncRequest(await c.req.json().catch(() => null), Date.now());
  if (!parsed.ok) return c.json({ error: "bad_request", detail: parsed.error }, 400);
  const { since, changes } = parsed.value;
  const db = c.env.DB;
  const now = Date.now();

  if (changes.length) {
    await db.batch(
      changes.map((t) =>
        db
          .prepare(
            `INSERT INTO tasks (id, user_id, text, status, deleted, created_at, updated_at, server_updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               text = excluded.text, status = excluded.status, deleted = excluded.deleted,
               updated_at = excluded.updated_at, server_updated_at = excluded.server_updated_at
             WHERE tasks.user_id = excluded.user_id AND excluded.updated_at > tasks.updated_at`,
          )
          .bind(t.id, user.id, t.text, t.status, t.deleted ? 1 : 0, t.createdAt, t.updatedAt, now),
      ),
    );
  }

  const query =
    since > 0
      ? db
          .prepare(
            `SELECT id, text, status, deleted, created_at, updated_at FROM tasks
             WHERE user_id = ?1 AND server_updated_at >= ?2 ORDER BY server_updated_at LIMIT 5000`,
          )
          .bind(user.id, since)
      : db
          .prepare(
            `SELECT id, text, status, deleted, created_at, updated_at FROM tasks
             WHERE user_id = ?1 AND deleted = 0 ORDER BY server_updated_at LIMIT 5000`,
          )
          .bind(user.id);
  const { results } = await query.all<TaskRow>();
  return c.json({
    now: now - SYNC_OVERLAP_MS,
    tasks: results.map((r) => ({
      id: r.id,
      text: r.text,
      status: r.status,
      deleted: r.deleted === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
});

app.post("/ai/tasks", async (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  const body = await c.req.json<{ text?: unknown; mode?: unknown }>().catch(() => ({}) as { text?: unknown; mode?: unknown });
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const mode: AiMode = body.mode === "breakdown" ? "breakdown" : "split";
  if (!text || text.length > 4000) return c.json({ error: "bad_request" }, 400);

  const limit = Number(c.env.AI_DAILY_LIMIT) || 200;
  const day = new Date().toISOString().slice(0, 10);
  const usage = await c.env.DB.prepare(
    `INSERT INTO ai_usage (user_id, day, count) VALUES (?1, ?2, 1)
     ON CONFLICT(user_id, day) DO UPDATE SET count = count + 1 RETURNING count`,
  )
    .bind(user.id, day)
    .first<{ count: number }>();
  if ((usage?.count ?? 0) > limit) return c.json({ error: "rate_limited" }, 429);

  if (c.env.AI_MOCK === "1") return c.json({ tasks: mockTasks(text, mode) });
  if (!c.env.AI) return c.json({ error: "ai_unavailable" }, 503);
  try {
    const tasks = await generateTasks(c.env.AI as never, c.env.AI_MODEL, text, mode);
    return c.json({ tasks });
  } catch (err) {
    console.error("workers ai failed", err);
    return c.json({ error: "ai_failed" }, 502);
  }
});

app.notFound((c) => c.json({ error: "not_found" }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal" }, 500);
});

export default app;
