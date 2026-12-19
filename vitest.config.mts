import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  resolve: { alias: { "@": root, "server-only": `${root}tests/empty.ts` } },
  test: { include: ["tests/unit/**/*.test.ts", "tests/db/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
});
