import { execSync } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { Connect, Plugin } from "vite";
import { defineConfig } from "vitest/config";
import pkg from "./package.json" with { type: "json" };

function commit() {
  try { return execSync("git rev-parse --short=7 HEAD", { encoding: "utf8" }).trim(); }
  catch { return "dev"; }
}

const MIME: Record<string, string> = { ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".wav": "audio/wav" };

/** Serves private/clips at /clips/* in dev and preview only; never copied into dist (not for publishing). */
function localClips(): Plugin {
  const dir = resolve("private/clips");
  const mw: Connect.NextHandleFunction = (req, res, next) => {
    const m = /^\/clips\/([^/?]+)/.exec(req.url ?? "");
    if (!m) return next();
    const file = resolve(dir, decodeURIComponent(m[1]!));
    const type = MIME[extname(file).toLowerCase()];
    if (!type || !file.startsWith(dir) || !existsSync(file)) { res.statusCode = 404; return res.end(); }
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "no-cache");
    createReadStream(file).pipe(res);
  };
  return {
    name: "local-clips",
    configureServer: s => void s.middlewares.use(mw),
    configurePreviewServer: s => void s.middlewares.use(mw),
  };
}

export default defineConfig(({ command }) => ({
  base: "./", // works under /emoji-charades/ on GitHub Pages
  plugins: [localClips()],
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
