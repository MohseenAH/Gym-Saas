import { createHash } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { local } from "./environment.mjs";
import { test, expect, phone, today, shift, verify, type User, type Gym, type Run } from "./fixtures";

const button = (root: Page | Locator, name: string | RegExp) =>
  root.getByRole("button", { name, exact: typeof name === "string" });
const route = (gym: Gym, path: string) => `/app/${gym.id}/${path}`;
const money = (amount: number) =>
  new RegExp("₹\\s*" + amount.toLocaleString("en-IN") + "(?:\\.00)?(?![\\d,.])");

const metric = (page: Page, grid: string, label: string) =>
  page.locator(`[aria-label="${grid}"] > *`).filter({ has: page.getByText(label, { exact: true }) });
const dashboardMetric = (page: Page, label: string) => metric(page, "Dashboard key metrics", label);

async function expectAmount(card: Locator, amount: number) {
  const value = card.locator("span.tabular-nums");
  await expect(value).toBeVisible();
  await expect(value).toHaveText(new RegExp("^₹\\s*" + amount.toLocaleString("en-IN") + "(?:\\.00)?$"));
}

async function signIn(page: Page, user: User, destination = "/smoke-control") {
  await page.context().clearCookies();
  await page.goto("/login?redirect=" + encodeURIComponent(destination));
  await page.locator("#login-email").fill(user.email);
  await page.locator("#login-password").fill(user.password);
  await button(page, "Log in").click();
  await page.waitForURL((url) => url.origin === local && url.pathname === destination);
  if (destination === "/smoke-control") {
    await expect(page.getByText("Both clients verified")).toBeVisible();
  }
}

async function submitAction(
  page: Page,
  action: "payment" | "expense" | "bulk" | "attendance" | "claim" | "invite" | "upi",
  args: unknown,
) {
  await verify(page);
  await page.getByLabel("Action request").fill(JSON.stringify({ action, args }));
  await button(page, "Submit action").click();
  const output = page.locator("output");
  await expect(output).not.toBeEmpty();
  return JSON.parse(await output.innerText());
}

async function expectReceipt(page: Page, paymentId: string, amount: number, due: number) {
  const receipt = page.locator("#printable-receipt");
  await expect(receipt).toBeVisible();
  await expect(receipt).toContainText("#" + paymentId.slice(0, 8).toUpperCase());
  await expectAmount(receipt.getByText("Total Amount Paid", { exact: true }).locator(".."), amount);
  await expect(receipt.getByText("Remaining Balance", { exact: true }).locator("..")).toContainText(money(due));
}

async function persistedRemainingDue(run: Run, membershipId: string) {
  const row = await run.one("memberships", { id: membershipId });
  expect(row.agreed_fee).not.toBeNull();
  expect(row.is_imported).toBe(false);
  const payments = await run.rows("payments", { membership_id: membershipId });
  const paid = payments
    .filter((p) => ["paid", "partial"].includes(p.payment_status))
    .reduce((sum, p) => sum + Number(p.amount), 0);
  return Math.max(0, Number(row.agreed_fee) - paid);
}

test("OWN-01 single-branch owner workspace creation and membership plan setup", async ({ run, page }) => {
  const owner = await run.user("owner");
  await signIn(page, owner, "/onboarding");

  const gymName = `Owner Single ${run.tag}`;
  await expect(page.getByRole("heading", { name: "Create your Gym Workspace" })).toBeVisible({ timeout: 75_000 });
  await page.locator('[name="gymName"]').fill(gymName);
  await page.locator('[name="branchName"]').fill("Main Branch");
  await page.locator('[name="fullName"]').fill("Single Branch Owner");
  await page.locator('[name="phone"]').fill(phone());
  await page.locator('form:has([name="gymName"]) button[type="submit"]').click();

  await page.waitForURL(/\/app\/[^/]+\/dashboard/);
  const account = await run.one("accounts", { owner_id: owner.id });
  const gym = await run.one("gyms", { account_id: account.id });
  const branches = await run.rows("branches", { gym_id: gym.id });
  expect(gym.name).toBe(gymName);
  expect(branches).toHaveLength(1);
  expect(branches[0].name).toBe("Main Branch");
  expect(await run.one("gym_users", { gym_id: gym.id, user_id: owner.id })).toMatchObject({
    role: "owner",
    status: "active",
  });
  await expect(page.getByRole("region", { name: "Key metrics", exact: true })).toBeVisible();

  await page.goto(`/app/${gym.id}/memberships?tab=plans`);
  await button(page, /^Create plan$/i).click();
  await page.locator("#create-plan-form-name").fill("Monthly Standard");
  await button(page.locator("#create-plan-form"), /30 days/i).click();
  await page.locator("#create-plan-form-price").fill("1000");
  await page.locator('button[form="create-plan-form"]').click();
  await expect(page.getByRole("heading", { name: "Monthly Standard", exact: true })).toBeVisible();

  const plan = await run.one("membership_plans", { branch_id: branches[0].id });
  expect(plan).toMatchObject({ name: "Monthly Standard", duration_days: 30, price: 1000, is_active: true });
});

test("OWN-02 member registration, partial payment, follow-up dues, remaining collection and receipt", async ({
  run,
  page,
}) => {
  const g = await run.gym("owner", { branches: 1, branchName: "Main Branch" });
  expect(g.branchCount).toBe(1);
  expect(g.other).toBeNull();
  const plan = await run.plan(g);
  await signIn(page, g.owner);

  await page.goto(route(g, "members"));
  await button(page, "Add member").click();
  await page.locator("#add-member-full-name").fill("Aarav Owner Member");
  const memberPhone = phone();
  await page.locator("#add-member-phone").fill(memberPhone);
  await button(page, "Continue").click();
  await page.locator("#add-member-plan").selectOption(plan);
  await button(page, "Continue").click();
  await page.getByText("Partial payment", { exact: true }).click();
  await page.locator("#add-member-amount-paid").fill("600");
  await page.locator('button[form="quick-enroll-form"]').click();
  await expect(page.getByText(/Aarav Owner Member has been added/)).toBeVisible();

  const member = await run.one("members", { gym_id: g.id, phone: memberPhone });
  const membership = await run.one("memberships", { member_id: member.id });
  const partialPay = await run.one("payments", { membership_id: membership.id });
  expect(membership).toMatchObject({ branch_id: g.branch, plan_id: plan, agreed_fee: 1000, status: "active" });
  expect(partialPay).toMatchObject({ amount: 600, payment_status: "partial" });
  expect(await persistedRemainingDue(run, membership.id)).toBe(400);

  await page.goto(route(g, `members/${member.id}`));
  await expect(page.getByText("Outstanding balance", { exact: true }).locator("..")).toContainText(money(400));
  await page.getByRole("tab", { name: /Payments/ }).click();
  await button(page, "Receipt").click();
  await expectReceipt(page, partialPay.id, 600, 400);
  await page.keyboard.press("Escape");

  // Follow-ups & Dues visibility for the unpaid ₹400 balance
  await page.goto(route(g, "follow-ups"));
  await expect(page.getByText("Aarav Owner Member")).toBeVisible();
  await expect(page.getByText(money(400)).first()).toBeVisible();

  // Remaining ₹400 balance collection and final receipt verification
  await page.goto(route(g, `members/${member.id}`));
  await page.getByRole("tab", { name: "Payments" }).click();
  await button(page, "Record payment").click();
  await page.locator("#mp-pay-amount").fill("400");
  await page.locator("#mp-pay-method").selectOption("upi");
  await button(page, "Save payment").click();
  await expect(page.locator("#mp-pay-amount")).toHaveCount(0);

  expect(await persistedRemainingDue(run, membership.id)).toBe(0);
  const allPayments = await run.rows("payments", { membership_id: membership.id });
  expect(allPayments).toHaveLength(2);
  const finalPay = allPayments.find((p) => p.id !== partialPay.id);
  expect(finalPay).toMatchObject({ amount: 400, payment_status: "paid", created_by: g.owner.id });

  await page.getByRole("tab", { name: "Payments" }).click();
  const finalPaymentRow = page.locator("div.divide-y > div").filter({ has: page.getByText(money(400)) });
  await button(finalPaymentRow, "Receipt").click();
  await expectReceipt(page, finalPay.id, 400, 0);
});

test("OWN-03 membership assignment, early renewal, manual attendance and duplicate prevention", async ({
  run,
  page,
}) => {
  const g = await run.gym("owner", { branches: 1, branchName: "Main Branch" });
  const plan = await run.plan(g);
  const memberId = await run.member(g, "Unassigned Single Member");
  await signIn(page, g.owner);

  // Assign membership to unassigned member
  await page.goto(route(g, "memberships?tab=unassigned"));
  await button(page, /^Assign/i).first().click();
  await page.locator("#assign-plan-select").selectOption(plan);
  await page.locator("#assign-amount-paid").fill("500");
  await page.locator("#assign-payment-method").selectOption("upi");
  await page.locator('button[form="assign-membership-form"]').click();
  await expect(page.locator("#assign-membership-form")).toHaveCount(0);

  const assigned = await run.one("memberships", { member_id: memberId });
  expect(assigned).toMatchObject({ branch_id: g.branch, plan_id: plan, agreed_fee: 1000, status: "active" });
  expect(await run.one("payments", { membership_id: assigned.id })).toMatchObject({
    amount: 500,
    payment_status: "partial",
  });
  expect(await persistedRemainingDue(run, assigned.id)).toBe(500);

  // Early renewal stacking dates + persisted renewal payment
  await page.goto(route(g, `members/${memberId}`));
  await button(page, "Renew").click();
  await page.locator("#renew-plan-select").selectOption(plan);
  await page.locator("#renew-amount-paid").fill("1000");
  await page.locator('button[form="renew-membership-form"]').click();
  await expect(page.locator("#renew-membership-form")).toHaveCount(0);

  const contracts = await run.rows("memberships", { member_id: memberId });
  expect(contracts).toHaveLength(2);
  const renewed = contracts.find((c) => c.id !== assigned.id);
  expect(contracts.find(c => c.id === assigned.id)).toMatchObject({
    status: "active", start_date: assigned.start_date, end_date: assigned.end_date,
  });
  expect(await persistedRemainingDue(run, assigned.id)).toBe(500);
  expect(renewed).toMatchObject({
    status: "active",
    start_date: shift(assigned.end_date, 1),
    end_date: shift(assigned.end_date, 30),
  });
  const renewalPay = await run.one("payments", { membership_id: renewed.id });
  expect(renewalPay).toMatchObject({ amount: 1000, payment_status: "paid" });
  await expectReceipt(page, renewalPay.id, 1000, 0);

  // Manual attendance + duplicate prevention
  await page.goto(route(g, "attendance"));
  await page.getByLabel("Search attendance members by name or phone").fill("Unassigned Single Member");
  await button(page, /^Check In$/i).click();
  await expect.poll(async () => (await run.rows("attendance", { member_id: memberId })).length).toBe(1);
  const check = await run.one("attendance", { member_id: memberId });
  expect(check).toMatchObject({
    branch_id: g.branch,
    verified_by: g.owner.id,
    check_in_date: today(),
    check_in_method: "staff_manual",
  });

  const duplicate = await submitAction(page, "attendance", {
    gymId: g.id,
    branchId: g.branch,
    memberId,
  });
  expect(duplicate).toMatchObject({ success: true, alreadyCheckedIn: true, checkInId: check.id });
  expect(await run.rows("attendance", { member_id: memberId })).toHaveLength(1);
});

test("OWN-04 expense creation, editing and dashboard/report financial reconciliation", async ({
  run,
  page,
}) => {
  const g = await run.gym("owner", { branches: 1, branchName: "Main Branch" });
  const plan = await run.plan(g);
  const { member, membership } = await run.contract(g, plan, 600, "Dashboard Reconcile Member");
  await signIn(page, g.owner);

  expect(
    await submitAction(page, "attendance", { gymId: g.id, branchId: g.branch, memberId: member }),
  ).toMatchObject({ success: true, alreadyCheckedIn: false });

  await page.goto(route(g, "expenses"));
  await button(page, "Add Expense").click();
  await page.locator("#expense-form-create-new-category").selectOption("rent");
  await page.locator("#expense-form-create-new-amount").fill("500");
  await page.locator("#expense-form-create-new-description").fill("Single branch rent " + run.tag);
  // HTTP 200 alone does not establish action success. Never print the Flight payload.
  const [response] = await Promise.all([
    page.waitForResponse(r => {
      const url = new URL(r.url());
      return url.origin === local && url.pathname === route(g, "expenses") &&
        r.request().method() === "POST" && !!r.request().headers()["next-action"];
    }),
    button(page, "Save Expense").click(),
  ]);
  console.log("OWN-04 create HTTP", response.status());
  // Check persistence before waiting on the refreshed overview.
  const rows = await run.rows("expenses", { gym_id: g.id });
  console.log("OWN-04 persisted expense count", rows.length);
  const outcome = await page.waitForFunction(() => {
    const form = document.getElementById("expense-form-create-new");
    if (!form) return "form closed";
    return form.querySelector('[role="alert"]') ? "form error" : false;
  });
  const actionState = await outcome.jsonValue();
  console.log("OWN-04 create outcome", actionState);
  expect(rows.length, "Persisted expense count after create").toBe(1);
  const [expense] = rows;
  const reference = createHash("sha256").update(expense.id).digest("hex").slice(0, 12);
  console.log("OWN-04 persisted expense fingerprint", reference);
  expect(expense).toMatchObject({ amount: 500, branch_id: g.branch, created_by: g.owner.id, status: "recorded" });
  expect(actionState).toBe("form closed");
  expect(response.ok()).toBe(true);
  const totalMetric = metric(page, "Expense overview metrics", "Total Expenses");
  await expectAmount(totalMetric, 500);

  await button(page, /^Actions for /).click();
  await button(page, "Edit Expense").click();
  await page.locator('form[id^="expense-form-edit-"] input[id$="-amount"]').fill("550");
  await button(page, "Update Expense").click();
  await expectAmount(totalMetric, 550);
  expect(await run.one("expenses", { id: expense.id })).toMatchObject({ amount: 550, status: "recorded" });
  expect(await run.one("payments", { membership_id: membership })).toMatchObject({ amount: 600, payment_status: "partial" });
  expect(await persistedRemainingDue(run, membership)).toBe(400);
  expect(await run.one("attendance", { member_id: member })).toMatchObject({ branch_id: g.branch, check_in_date: today() });

  await page.goto(route(g, "reports?tab=financial"));
  await expectAmount(metric(page, "Financial key metrics", "Total expenses"), 550);
  await expectAmount(metric(page, "Financial key metrics", "Collections"), 600);
  await expectAmount(metric(page, "Financial key metrics", "Net cash surplus"), 50);

  await page.goto(route(g, "dashboard"));
  await expect(dashboardMetric(page, "Active members").getByText("1", { exact: true })).toBeVisible();
  await expectAmount(dashboardMetric(page, "Revenue collected"), 600);
  await expectAmount(dashboardMetric(page, "Pending dues"), 400);
  await expect(dashboardMetric(page, "Today's attendance").getByText("1", { exact: true })).toBeVisible();
});

test("OWN-05 quick migration with incomplete historical financials and gym settings update", async ({
  run,
  page,
}) => {
  const g = await run.gym("owner", { branches: 1, branchName: "Main Branch" });
  await run.insert("membership_plans", {
    branch_id: g.branch,
    name: "Monthly Standard",
    duration_days: 30,
    price: 1000,
    is_active: true,
  });
  await signIn(page, g.owner);

  await page.goto(route(g, "members"));
  await button(page, /Bulk import/i).click();

  const knownPhone = phone();
  const unknownPhone = phone();
  const csv = [
    "Full Name,Phone,Email,Joining Date,Membership Plan,Start Date,Expiry Date,Amount to Pay,Previously Paid,Pending Dues,Notes",
    `Known Migrated,${knownPhone},,${today()},Monthly Standard,${today()},${shift(today(), 29)},1000,600,400,Known balance`,
    `Unknown History,${unknownPhone},,${shift(today(), -60)},Monthly Standard,${shift(today(), -60)},${shift(today(), -31)},,,,Blank opening balance`,
  ].join("\n");

  await page.locator('input[type="file"]').setInputFiles({
    name: "owner-single-branch-migration.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf-8"),
  });

  await button(page, "Review records").click();
  const ready = page.locator("p").filter({ hasText: /^Ready to import$/ }).locator("..");
  await expect(ready.locator("p.tabular-nums")).toHaveText("2");
  await button(page, /Import 2/).click();
  await expect(page.getByText(/Migration completed/i)).toBeVisible({ timeout: 20_000 });
  await button(page, "View members").click();

  const unknownMember = await run.one("members", { gym_id: g.id, phone: unknownPhone });
  const unknownContract = await run.one("memberships", { member_id: unknownMember.id });
  const knownMember = await run.one("members", { gym_id: g.id, phone: knownPhone });
  expect(await run.one("memberships", { member_id: knownMember.id })).toMatchObject({
    is_imported: true, agreed_fee: 1000, opening_paid_amount: 600, opening_due_amount: 400,
  });
  expect(await run.rows("payments", { gym_id: g.id })).toEqual([]);
  expect(unknownContract).toMatchObject({
    is_imported: true,
    opening_paid_amount: null,
    opening_due_amount: null,
  });

  await page.goto(route(g, `members/${unknownMember.id}`));
  await expect(page.getByText("Opening balance not recorded", { exact: true })).toBeVisible();

  // Gym Settings persistence
  await page.goto(route(g, "settings"));
  const updatedName = `Updated Single ${run.tag}`;
  const updatedPhone = phone();
  await page.locator("#settings-gym-name").fill(updatedName);
  await page.locator("#settings-gym-phone").fill(updatedPhone);
  await page.locator("#settings-gym-email").fill(`owner-${run.tag}@gymapra-test.local`);
  await page.locator("#settings-gym-address").fill("42 FC Road, Pune");
  await button(page, "Save changes").click();
  await expect(page.getByText("Gym profile updated successfully.")).toBeVisible();

  const updatedGym = await run.one("gyms", { id: g.id });
  expect(updatedGym).toMatchObject({
    name: updatedName,
    email: `owner-${run.tag}@gymapra-test.local`,
    address: "42 FC Road, Pune",
  });
  expect(updatedGym.phone).toBe(updatedPhone);
});
