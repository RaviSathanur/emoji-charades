import { execSync } from "node:child_process";
import { defineConfig } from "vitest/config";
import pkg from "./package.json" with { type: "json" };

function commit() {
  try { return execSync("git rev-parse --short=7 HEAD", { encoding: "utf8" }).trim(); }
  catch { return "dev"; }
}

export default defineConfig(({ command }) => ({
  base: "./", // works under /emoji-charades/ on GitHub Pages
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(command === "build" ? commit() : "dev"),
  },
  server: {
    host: "127.0.0.1", // Spotify redirect URIs use 127.0.0.1, not localhost/::1
  },
  build: { rollupOptions: { input: ["index.html", "host.html"] } },
  test: { include: ["tests/**/*.test.ts"] },
}));
