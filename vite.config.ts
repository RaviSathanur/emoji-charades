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
    proxy: {
      // Fresh Deezer track JSON (incl. short-lived preview URL) for local clip hints.
      "/deezer": {
        target: "https://api.deezer.com",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/deezer/, ""),
      },
    },
  },
  build: { rollupOptions: { input: ["index.html", "host.html"] } },
  test: { include: ["tests/**/*.test.ts"] },
}));
