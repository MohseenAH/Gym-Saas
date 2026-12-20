import { test, expect } from "./fixtures";
import { readFileSync } from "node:fs";
import { failureLog, local } from "./environment.mjs";

test("Preflight — real server and browser clients point to staging without making database requests", async ({ page }) => {
  const blocked: string[] = [];
  const offset = readFileSync(failureLog, "utf8").length;
  page.on("pageerror", () => blocked.push("uncaught page exception"));
  await page.route("**/*", route => {
    if (new URL(route.request().url()).origin === local) return route.continue();
    blocked.push("external request");
    return route.abort();
  });
  await page.goto(local + "/smoke-control");
  await expect(page.getByText("Both clients verified")).toBeVisible();
  // The disabled claim action returns locally, exercising the real Next form transport.
  await page.getByLabel("Action request").fill(JSON.stringify({ action: "claim", args: "offline-probe" }));
  await page.getByRole("button", { name: "Submit action" }).click();
  await expect(page.locator("output")).toContainText("Member portal claim links are temporarily disabled");
  await page.goto(local + "/login");
  await expect(page.locator("#login-email")).toBeVisible();
  await expect(page.locator("#login-password")).toBeVisible();
  expect(blocked).toEqual([]);
  expect(readFileSync(failureLog, "utf8").slice(offset)).toBe("");
});
