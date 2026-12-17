/** Bindings and vars from wrangler.jsonc, plus local/test-only flags. */
export type AppEnv = Env & {
  /** "1" enables POST /api/auth/dev. Only ever set in local dev and tests. */
  DEV_LOGIN?: string;
  /** "1" replaces Workers AI with a deterministic local stub. Local dev and tests only. */
  AI_MOCK?: string;
};

export type User = {
  id: string;
  email: string;
  name: string;
  picture: string;
};

export type Vars = { user: User | null };
