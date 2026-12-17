import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

/**
 * Writes every emitted file into dist/sw.js so the service worker can cache the
 * whole app on first visit, including chunks that load lazily (e.g. the drag
 * gesture), and works fully offline afterwards.
 */
function precacheManifest(): Plugin {
  let files: string[] = [];
  return {
    name: "precache-manifest",
    apply: "build",
    generateBundle(_, bundle) {
      files = Object.keys(bundle).filter((f) => !f.endsWith(".map") && f !== "index.html");
    },
    writeBundle(options) {
      const dir = options.dir ?? "dist";
      const path = resolve(dir, "sw.js");
      const urls = ["/", ...files.map((f) => `/${f}`), "/manifest.webmanifest", "/icon.svg", "/icons/icon-192.png"];
      const version = createHash("sha256").update(urls.join("\n")).digest("hex").slice(0, 10);
      const sw = readFileSync(path, "utf8")
        .replace('"__PRECACHE__"', JSON.stringify(urls))
        .replace("__VERSION__", version);
      writeFileSync(path, sw);
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
  server: {
    // `npm run dev` serves the UI; run `wrangler dev` alongside for /api.
    proxy: { "/api": "http://localhost:8787" },
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
