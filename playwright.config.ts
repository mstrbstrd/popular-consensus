import { defineConfig, devices } from "@playwright/test";

// The browser suite resets demo data. Never reuse the running app or its schema.
const database = new URL(process.env.PC_E2E_DATABASE_URL ?? "postgresql://pc:pc@127.0.0.1:5432/popular_consensus");
if (!["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)) throw new Error("Browser tests require local PostgreSQL");
database.searchParams.set("schema", "pc_e2e");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: "http://127.0.0.1:3001",
    trace: "on-first-retry"
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { executablePath: process.env.PC_CHROMIUM_EXECUTABLE }
      }
    }
  ],
  webServer: [
    {
      command: "pnpm db:upgrade && pnpm exec prisma db push --skip-generate --schema packages/db/prisma/schema.prisma && pnpm --filter @pc/api start",
      env: {
        DATABASE_URL: database.href, PORT: "4001", HOST: "127.0.0.1", ARTIFACT_DIR: process.cwd() + "/data/e2e-artifacts",
        // Exercise both sides of the real deadline in the isolated browser suite.
        PC_CROWD_SANDBOX: "true", PC_OFFLINE_FAST_TIMERS: "true", PC_BOND_APPEAL_WINDOW_SECONDS: "3", PC_RESERVE_ESCALATION_SECONDS: "4", PC_COUNCIL_ESCALATION_SECONDS: "6"
      },
      url: "http://127.0.0.1:4001/health",
      reuseExistingServer: false,
      timeout: 120_000
    },
    {
      command: "pnpm --filter @pc/web start:e2e",
      url: "http://127.0.0.1:3001",
      reuseExistingServer: false,
      timeout: 120_000
    }
  ]
});
