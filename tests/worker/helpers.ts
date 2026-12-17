import { SELF } from "cloudflare:test";

export const ORIGIN = "https://flicktask.test";

export type Session = { cookie: string };

export function api(path: string, init: RequestInit & { session?: Session; json?: unknown } = {}) {
  const headers = new Headers(init.headers);
  if (init.session) headers.set("Cookie", init.session.cookie);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }
  return SELF.fetch(`${ORIGIN}/api${path}`, { ...init, headers, body });
}

export async function login(email = "a@example.com"): Promise<Session> {
  const res = await api("/auth/dev", { method: "POST", json: { email, name: email.split("@")[0] } });
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  const setCookie = res.headers.get("Set-Cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  if (!cookie.startsWith("ft_session=")) throw new Error(`no session cookie: ${setCookie}`);
  return { cookie };
}

let n = 0;
export function task(overrides: Partial<{ id: string; text: string; status: string; deleted: boolean; createdAt: number; updatedAt: number }> = {}) {
  const now = Date.now();
  n++;
  return {
    id: crypto.randomUUID(),
    text: `task ${n}`,
    status: "todo",
    deleted: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export async function sync(session: Session, changes: unknown[] = [], since = 0) {
  const res = await api("/sync", { method: "POST", session, json: { since, changes } });
  return { status: res.status, body: (await res.json()) as { now: number; tasks: Array<Record<string, unknown>> } };
}
