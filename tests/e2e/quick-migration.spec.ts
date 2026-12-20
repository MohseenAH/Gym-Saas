import { test, expect } from "@playwright/test";
import { createTestOwnerFixture, generateRunId } from "../fixtures/run-id";

/**
 * Browser smoke test for Quick Member Migration (QM-01 / QM-02).
 * Run only against an isolated Supabase backend via PLAYWRIGHT_BASE_URL.
 */
test.describe("Quick Member Migration Browser Smoke", () => {
  test("QM-E2E-001: Blocks import with 0 plans, imports active CSV, and syncs Members/Payments/Attendance", async ({
    page,
  }) => {
    const runId = generateRunId();
    const owner = createTestOwnerFixture(runId);

    // 1. Owner signup & workspace boot
    await page.goto("/signup");
    await page.locator('input[name="fullName"]').fill(owner.fullName);
    await page.locator('input[name="gymName"]').fill(owner.gymName);
    await page.locator('input[name="phone"]').fill(owner.phone);
    await page.locator('input[name="email"]').fill(owner.email);
    await page.locator('input[name="password"]').fill(owner.password);
    await page.getByRole("button", { name: /Complete Setup & Launch/i }).click();

    await expect(page).toHaveURL(/\/app\/([0-9a-fA-F-]+)\/dashboard/, { timeout: 30000 });

    // 2. Verify empty-gym plan blocker inside Quick Migration modal
    await page.getByRole("button", { name: /Bulk import members/i }).click();
    await expect(page.getByText(/Create a membership plan first/i)).toBeVisible();
    await page.getByRole("button", { name: /Cancel/i }).click();

    // 3. Create one active plan
    await page.getByRole("link", { name: /Create plans/i }).click();
    await expect(page).toHaveURL(/\/memberships/);
    await page.getByRole("button", { name: /Membership Plans/i }).click();
    await page.getByRole("button", { name: /Create Plan/i }).first().click();
    await page.locator('input[placeholder*="Monthly Standard"]').fill("Monthly Standard");
    await page.locator('input[placeholder="0.00"]').fill("1500");
    await page.getByRole("button", { name: "Create Plan", exact: true }).click();
    await expect(page.getByText("Monthly Standard").first()).toBeVisible();

    // 4. Upload canonical CSV on Members page
    await page.getByRole("link", { name: "Members", exact: true }).click();
    await expect(page).toHaveURL(/\/members/);
    await page.getByRole("button", { name: /Bulk import/i }).click();

    const today = new Date().toISOString().slice(0, 10);
    const futureStart = "2099-01-01";
    const futureEnd = "2099-01-30";
    const expiredStart = "2026-01-01";
    const expiredEnd = "2026-01-30";

    const phoneActive = `98${String(Date.now()).slice(-8)}`;
    const phoneExpired = `97${String(Date.now()).slice(-8)}`;
    const phoneFuture = `96${String(Date.now()).slice(-8)}`;

    const csvContent = [
      "Full Name,Phone,Email,Joining Date,Membership Plan,Start Date,Expiry Date,Amount to Pay,Previously Paid,Pending Dues,Notes",
      `Active Migrated,${phoneActive},,${today},Monthly Standard,${today},2099-12-31,1500,1000,500,Morning`,
      `Expired Migrated,${phoneExpired},,2025-12-01,Monthly Standard,${expiredStart},${expiredEnd},1500,1200,300,Expired with dues`,
      `Future Unknown,${phoneFuture},,,Monthly Standard,${futureStart},${futureEnd},,,,Unknown financials`,
    ].join("\n");

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "quick-migration-smoke.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csvContent, "utf-8"),
    });

    await page.getByRole("button", { name: /Review records/i }).click();
    await expect(page.getByText("Ready to import")).toBeVisible();

    await page.getByRole("button", { name: /Import 3 members/i }).click();
    await expect(page.getByText(/Migration completed/i)).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: /View members/i }).click();

    // 5. Verify imported records + status separation (Active / Expired / Upcoming)
    await expect(page.getByText("Active Migrated")).toBeVisible();
    await expect(page.getByText("Expired Migrated")).toBeVisible();
    await expect(page.getByText("Future Unknown")).toBeVisible();

    // 6. Verify attendance allows Active Migrated & blocks Future Unknown
    await page.getByRole("link", { name: "Attendance", exact: true }).click();
    await expect(page.getByText("Active Migrated")).toBeVisible();
    await expect(page.getByText(/Starts 2099-01-01/i)).toBeVisible();
  });
});
