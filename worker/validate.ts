export type Status = "todo" | "doing" | "done";

export type TaskDTO = {
  id: string;
  text: string;
  status: Status;
  deleted: boolean;
  createdAt: number;
  updatedAt: number;
};

export type TaskRow = {
  id: string;
  text: string;
  status: Status;
  deleted: number;
  created_at: number;
  updated_at: number;
};

export const MAX_TEXT = 2000;
export const MAX_CHANGES = 500;
const STATUSES = new Set<string>(["todo", "doing", "done"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Client clocks may run ahead; anything further in the future than this is rejected. */
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseTask(input: unknown, now: number): Result<TaskDTO> {
  if (!input || typeof input !== "object") return { ok: false, error: "task must be an object" };
  const t = input as Record<string, unknown>;
  if (typeof t.id !== "string" || !UUID.test(t.id)) return { ok: false, error: "id must be a UUID" };
  if (typeof t.text !== "string" || t.text.length > MAX_TEXT) return { ok: false, error: "text too long" };
  if (typeof t.status !== "string" || !STATUSES.has(t.status)) return { ok: false, error: "bad status" };
  if (typeof t.deleted !== "boolean") return { ok: false, error: "deleted must be boolean" };
  for (const key of ["createdAt", "updatedAt"] as const) {
    const v = t[key];
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v <= 0 || v > now + MAX_CLOCK_SKEW_MS) {
      return { ok: false, error: `bad ${key}` };
    }
  }
  return {
    ok: true,
    value: {
      id: t.id.toLowerCase(),
      text: t.text,
      status: t.status as Status,
      deleted: t.deleted,
      createdAt: t.createdAt as number,
      updatedAt: t.updatedAt as number,
    },
  };
}

export function parseSyncRequest(input: unknown, now: number): Result<{ since: number; changes: TaskDTO[] }> {
  if (!input || typeof input !== "object") return { ok: false, error: "body must be an object" };
  const body = input as Record<string, unknown>;
  const since = body.since ?? 0;
  if (typeof since !== "number" || !Number.isSafeInteger(since) || since < 0) return { ok: false, error: "bad since" };
  const raw = body.changes ?? [];
  if (!Array.isArray(raw)) return { ok: false, error: "changes must be an array" };
  if (raw.length > MAX_CHANGES) return { ok: false, error: "too many changes" };
  // The same id twice in one batch: keep the newest edit.
  const byId = new Map<string, TaskDTO>();
  for (const item of raw) {
    const parsed = parseTask(item, now);
    if (!parsed.ok) return parsed;
    const prev = byId.get(parsed.value.id);
    if (!prev || parsed.value.updatedAt > prev.updatedAt) byId.set(parsed.value.id, parsed.value);
  }
  return { ok: true, value: { since, changes: [...byId.values()] } };
}
