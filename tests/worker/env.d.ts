import type { D1Migration } from "cloudflare:test";

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[];
      DEV_LOGIN?: string;
      AI_MOCK?: string;
    }
  }
}
