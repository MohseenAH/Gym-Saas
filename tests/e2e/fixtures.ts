import { readFileSync } from "node:fs";
import { test as base, expect, type Page } from "@playwright/test";
import { E2E_LOCAL_ORIGIN } from "../helpers/staging-env.mjs";
import { e2eFailureLog } from "./server.js";

export const test = base.extend<{ offlineIsolation: void }>({
  offlineIsolation: [
    async ({ context, page }, runTest) => {
      const offline = process.env.GYMAPRA_E2E_OFFLINE === "1";
      const faults: string[] = [];
      const offset = offline ? readFileSync(e2eFailureLog, "utf8").length : 0;

      if (offline) {
        const allowedLocalOrigins = new Set([
          E2E_LOCAL_ORIGIN,
          E2E_LOCAL_ORIGIN.replace("127.0.0.1", "localhost"),
        ]);
        await context.route("**/*", (route) => {
          const url = new URL(route.request().url());
          if (allowedLocalOrigins.has(url.origin)) {
            return route.continue();
          }
          faults.push(`blocked external browser request: ${url.origin}`);
          return route.abort("blockedbyclient");
        });
        page.on("pageerror", () => faults.push("uncaught page exception"));
      }

      try {
        await runTest();
      } finally {
        if (offline) {
          const serverFaults = readFileSync(e2eFailureLog, "utf8")
            .slice(offset)
            .split("\n")
            .filter(Boolean);
          expect([...faults, ...serverFaults], "offline E2E network isolation faults").toEqual([]);
        }
      }
    },
    { auto: true },
  ],
});

export { expect, type Page };
