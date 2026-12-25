import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  resolve: { alias: { "@": root, "server-only": `${root}tests/empty.ts` } },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["tests/{unit,db,server,components}/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    unstubGlobals: true,
    unstubEnvs: true,
    restoreMocks: true,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      include: ["app/**/*.{ts,tsx}", "components/**/*.tsx", "lib/**/*.ts", "proxy.ts", "instrumentation.ts"],
      reporter: ["text", "html"],
      thresholds: { statements: 90, branches: 85, functions: 90, lines: 90 },
    },
  },
});
