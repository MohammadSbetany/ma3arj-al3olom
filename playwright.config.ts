import { defineConfig, devices } from "@playwright/test";

// another run on the same computer needs its own ports and database
const PORT = Number(process.env.E2E_PORT ?? 3210);
const FAKE = PORT + 1;
const env = {
  LOCAL_DB_DIR: PORT === 3210 ? ".data/e2e" : `.data/e2e-${PORT}`, E2E_BOOK: "althfa-alsnya-shrh-almqdma-alajrwmya", PORT: String(PORT), FAKE_PORT: String(FAKE),
  GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", GOOGLE_AUTH_URL: `http://127.0.0.1:${FAKE}/google/auth`, GOOGLE_TOKEN_URL: `http://127.0.0.1:${FAKE}/google/token`,
  // the second owner belongs to tests/e2e/function.spec.ts, so that the first one's first login stays with learn.spec.ts
  ADMIN_EMAILS: "malik@gmail.com,sahib@gmail.com",
  NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", DATABASE_URL: "",
  // each test visitor gives an address of its own (tests/e2e/helpers.ts), so that their limits stay apart
  TRUST_FORWARDED: "1",
};
Object.assign(process.env, env);

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: `test-results/${PORT}`,
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: `http://localhost:${PORT}`, locale: "ar", trace: "retain-on-failure",
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  // every-page.spec.ts opens each kind of page at three sizes; function.spec.ts runs on a computer and on a phone
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /every-page/ },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 }, hasTouch: true }, testMatch: /browse|every-page|function/ },
    // an iPhone's size, touch and name, drawn by the one browser that CI installs
    { name: "iphone", use: { ...devices["iPhone 13"], browserName: "chromium" }, testMatch: /every-page/ },
    { name: "computer", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } }, testMatch: /every-page/ },
  ],
  webServer: [
    { command: "node tests/e2e/fake-services.mjs", port: FAKE, env },
    // the database is prepared first, then the production build is served
    { command: "tsx --conditions=react-server tests/e2e/prepare.ts && next start", port: PORT, env, timeout: 120_000 },
  ],
});
