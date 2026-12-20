import { defineConfig, devices } from "@playwright/test";
import {
  E2E_LOCAL_ORIGIN,
  assertStagingEnvironment,
  buildSafeHostEnvironment,
} from "./tests/helpers/staging-env.mjs";

const offlineMode = process.env.GYMAPRA_E2E_OFFLINE === "1";

assertStagingEnvironment({
  localOrigin: E2E_LOCAL_ORIGIN,
  requireServiceKey: false,
  ...(offlineMode
    ? {}
    : {
        approvalEnv: "GYMAPRA_E2E_APPROVED",
        expectedApproval: "YES_STAGING_E2E",
      }),
});

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 60000,
  expect: {
    timeout: 20000,
  },
  reporter: [["./tests/smoke/redact.ts"], ["list"]],
  use: {
    baseURL: E2E_LOCAL_ORIGIN,
    launchOptions: {
      env: buildSafeHostEnvironment() as Record<string, string>,
    },
    serviceWorkers: "block",
    trace: {
      mode: "retain-on-failure",
      screenshots: false,
      snapshots: false,
      sources: false,
      attachments: false,
    },
    screenshot: "off",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  globalSetup: "./tests/e2e/server.js",
});
