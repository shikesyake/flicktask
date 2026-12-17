// Writes .wrangler.e2e.json: the production config minus the remote-only AI
// binding, plus the local-only flags the end-to-end tests need.
import { readFileSync, writeFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
delete config.ai;
delete config.$schema;
config.vars = { ...config.vars, DEV_LOGIN: "1", AI_MOCK: "1", GOOGLE_CLIENT_ID: "" };
writeFileSync(new URL("../.wrangler.e2e.json", import.meta.url), JSON.stringify(config, null, 2));
