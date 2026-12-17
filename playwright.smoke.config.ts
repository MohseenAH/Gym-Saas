import { defineConfig } from "@playwright/test";
import { environment, hostEnvironment, local } from "./tests/smoke/environment.mjs";

environment();

export default defineConfig({
  testDir: "./tests/smoke",
  testMatch: "**/*.spec.ts",
  outputDir: "smoke-artifacts/results",
  workers: 1,
  // Stop before provisioning another workspace if a workflow or its teardown fails.
  maxFailures: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [["./tests/smoke/redact.ts"], ["list"], ["html", { outputFolder: "smoke-artifacts/report", open: "never" }]],
  use: {
    baseURL: local,
    browserName: "chromium",
    headless: true,
    launchOptions: { env: hostEnvironment() as Record<string, string> },
    viewport: { width: 1440, height: 980 },
    timezoneId: "Asia/Kolkata",
    serviceWorkers: "block",
    actionTimeout: 20_000,
    navigationTimeout: 75_000,
    // The auto fixture masks screenshots. Persist only redacted action traces.
    trace: { mode: "retain-on-failure", screenshots: false, snapshots: false, sources: false, attachments: false },
  },
  globalSetup: "./tests/smoke/server.js",
});
