import { defineConfig, devices } from "@playwright/test";

const PORT = 3210;
const FAKE = 3211;
const env = {
  LOCAL_DB_DIR: ".data/e2e", E2E_BOOK: "althfa-alsnya-shrh-almqdma-alajrwmya", E2E_FIQH: "altfsyr-walbyan-lahkam-alqran", PORT: String(PORT), FAKE_PORT: String(FAKE),
  ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE}`, GEMINI_API_KEY: "",
  GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", GOOGLE_AUTH_URL: `http://127.0.0.1:${FAKE}/google/auth`, GOOGLE_TOKEN_URL: `http://127.0.0.1:${FAKE}/google/token`,
  DAILY_QUESTION_LIMIT: "5",
  NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", DATABASE_URL: "",
};
Object.assign(process.env, env);

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: `http://localhost:${PORT}`, locale: "ar", trace: "retain-on-failure",
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 }, hasTouch: true }, testMatch: /browse/ },
  ],
  webServer: [
    { command: "node tests/e2e/fake-services.mjs", port: FAKE, env },
    // the database is prepared first, then the production build is served
    { command: "tsx --conditions=react-server tests/e2e/prepare.ts && next start", port: PORT, env, timeout: 120_000 },
  ],
});
