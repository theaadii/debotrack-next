import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// ponytail: workaround for vitest-dev/vitest#11872 (open as of 5.1.2). On Windows, when the
// vitest CLI is started from a lower-case drive path (c:\...), Vitest loads its runtime twice
// (file:///c:/... and file:///C:/...) and every suite dies at describe() with
// "Cannot read properties of undefined (reading 'config')". It is already loaded by the time
// this config runs, so re-run the same command from the upper-case path. Delete once fixed upstream.
const entry = process.argv[1] ?? "";
if (process.platform === "win32" && /^[a-z]:/.test(entry) && /[\\/]vitest\.mjs$/.test(entry)) {
  const up = (p: string) => p.replace(/^[a-z]:/, (d) => d.toUpperCase());
  const { status } = spawnSync(process.execPath, [...process.execArgv, up(entry), ...process.argv.slice(2)], {
    cwd: up(process.cwd()),
    stdio: "inherit",
  });
  process.exit(status ?? 1);
}

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./src/test/server-only.ts", import.meta.url)),
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
