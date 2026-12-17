import type { Task } from "./logic";

export type User = { id: string; email: string; name: string; picture: string };
export type Config = { googleClientId: string | null; devLogin: boolean };

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(`${status} ${code}`);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, data.error ?? "error");
  }
  return (await res.json()) as T;
}

export const api = {
  config: () => call<Config>("/config"),
  me: () => call<{ user: User }>("/me"),
  google: (credential: string) => call<{ user: User }>("/auth/google", { credential }),
  devLogin: (email: string) => call<{ user: User }>("/auth/dev", { email, name: email.split("@")[0] }),
  logout: () => call<{ ok: true }>("/auth/logout", {}),
  deleteAccount: () => call<{ ok: true }>("/account/delete", {}),
  sync: (since: number, changes: Task[]) => call<{ now: number; tasks: Task[] }>("/sync", { since, changes }),
  aiTasks: (text: string, mode: "split" | "breakdown") => call<{ tasks: string[] }>("/ai/tasks", { text, mode }),
};
