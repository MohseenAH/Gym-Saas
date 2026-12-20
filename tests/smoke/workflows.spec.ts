import type { Locator, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { failureLog, faultFile, local } from "./environment.mjs";
import { test, expect, phone, today, shift, verify, type User, type Gym, type Run } from "./fixtures";

const button = (root: Page | Locator, name: string | RegExp) => root.getByRole("button", { name, exact: typeof name === "string" });
const route = (gym: Gym, path: string) => "/app/" + gym.id + "/" + path;
const target = (gym: Gym, memberId: string) => ({ gymId: gym.id, branchId: gym.branch, memberId });
const money = (amount: number) => new RegExp("₹\\s*" + amount.toLocaleString("en-IN") + "(?:\\.00)?(?![\\d,.])");

async function signIn(page: Page, user: User, destination = "/smoke-control", suspended = false) {
  await page.context().clearCookies();
  await page.goto("/login?redirect=" + encodeURIComponent(destination));
  await page.locator("#login-email").fill(user.email);
  await page.locator("#login-password").fill(user.password);
  await button(page, "Log in").click();
  if (suspended) {
    await expect(page.getByText(/account access is suspended or unavailable/i)).toBeVisible();
    return;
  }
  await page.waitForURL(url => url.origin === local && url.pathname === destination);
  if (destination === "/smoke-control") await expect(page.getByText("Both clients verified")).toBeVisible();
}

// For commands that the UI deliberately hides or de-duplicates, invoke the same
// exported Next action through a browser form in the disposable app snapshot.
async function submit(page: Page, action: "payment" | "expense" | "bulk" | "attendance" | "claim" | "invite" | "upi", args: unknown) {
  await verify(page);
  await page.getByLabel("Action request").fill(JSON.stringify({ action, args }));
  await button(page, "Submit action").click();
  const output = page.locator("output");
  await expect(output).not.toBeEmpty();
  return JSON.parse(await output.innerText());
}

async function profile(page: Page, gym: Gym, member: string) {
  await page.goto(route(gym, "members/" + member));
  await expect(page.getByRole("tablist", { name: "Member details" })).toBeVisible();
}

async function balance(page: Page, due: number) {
  await expect(page.getByText("Outstanding balance", { exact: true }).locator("..")).toContainText(money(due));
}

async function receipt(page: Page, paymentId: string, amount: number, due: number) {
  const receipt = page.locator("#printable-receipt");
  await expect(receipt).toBeVisible();
  await expect(receipt).toContainText("#" + paymentId.slice(0, 8).toUpperCase());
  await expect(receipt).toContainText("Smoke Monthly");
  await expect(receipt).toContainText(money(amount));
  await expect(receipt.getByText("Remaining Balance", { exact: true }).locator("..")).toContainText(money(due));
}

async function remaining(run: Run, membership: string) {
  const row = await run.one("memberships", { id: membership });
  expect(row.is_imported).toBe(false);
  expect(Number(row.agreed_fee)).toBe(1000);
  const payments = await run.rows("payments", { membership_id: membership });
  return Number(row.agreed_fee) - payments.filter(p => ["paid", "partial"].includes(p.payment_status))
    .reduce((sum, p) => sum + Number(p.amount), 0);
}

async function paymentForm(page: Page, amount: number) {
  await page.getByRole("tab", { name: "Payments" }).click();
  await button(page, "Record payment").click();
  await page.locator("#mp-pay-amount").fill(String(amount));
  await page.locator("#mp-pay-method").selectOption("upi");
  return button(page, "Save payment");
}

async function renew(page: Page, plan: string, amount: number) {
  await button(page, "Renew").click();
  await page.locator("#renew-plan-select").selectOption(plan);
  await page.locator("#renew-amount-paid").fill(String(amount));
  await page.locator('button[form="renew-membership-form"]').click();
  await expect(page.locator("#renew-membership-form")).toHaveCount(0);
}

test("SMK-01 verified owner login and UI onboarding", async ({ run, page }) => {
  const owner = await run.user("owner");
  await signIn(page, owner, "/onboarding");
  const name = "Smoke Gym " + run.tag;
  await page.locator('[name="gymName"]').fill(name);
  await page.locator('[name="branchName"]').fill("Smoke Central");
  await page.locator('[name="fullName"]').fill("Fictional Owner");
  await page.locator('[name="phone"]').fill(phone());
  await page.locator('form:has([name="gymName"]) button[type="submit"]').click();
  await page.waitForURL(/\/app\/[^/]+\/dashboard/);
  const account = await run.one("accounts", { owner_id: owner.id });
  const gym = await run.one("gyms", { account_id: account.id });
  expect(gym.name).toBe(name);
  expect((await run.one("branches", { gym_id: gym.id })).name).toBe("Smoke Central");
  expect((await run.one("gym_users", { gym_id: gym.id, user_id: owner.id })).role).toBe("owner");
  await expect(page).toHaveURL(local + "/app/" + gym.id + "/dashboard");
  await expect(page.getByRole("region", { name: "Key metrics", exact: true })).toBeVisible();
});

test("SMK-02 create, edit and archive a plan with a retained contract", async ({ run, page }) => {
  const g = await run.gym();
  const url = route(g, "memberships?tab=plans&branchId=" + g.branch);
  await signIn(page, g.owner);
  await page.goto(url);
  await button(page, /^Create plan$/i).click();
  await page.locator("#create-plan-form-name").fill("Smoke Monthly");
  const branch = page.locator("#create-plan-form-branch");
  if (await branch.count()) await branch.selectOption(g.branch);
  await button(page.locator("#create-plan-form"), /30 days/i).click();
  await page.locator("#create-plan-form-price").fill("1000");
  await page.locator('button[form="create-plan-form"]').click();
  await expect(page.getByRole("heading", { name: "Smoke Monthly", exact: true })).toBeVisible();
  const plan = await run.one("membership_plans", { branch_id: g.branch });
  expect(plan).toMatchObject({ price: 1000, duration_days: 30, is_active: true });
  await button(page, "Edit").click();
  await page.locator("#edit-plan-form-name").fill("Smoke Standard");
  await page.locator('button[form="edit-plan-form"]').click();
  await expect(page.getByRole("heading", { name: "Smoke Standard", exact: true })).toBeVisible();
  expect((await run.one("membership_plans", { id: plan.id })).name).toBe("Smoke Standard");
  const { membership } = await run.contract(g, plan.id);
  await page.reload();
  page.once("dialog", d => d.type() === "confirm" && d.message().startsWith("Archive plan") ? d.accept() : d.dismiss());
  await button(page, "Archive").click();
  await expect.poll(async () => (await run.one("membership_plans", { id: plan.id })).is_active).toBe(false);
  expect(await run.one("memberships", { id: membership })).toMatchObject({ plan_id: plan.id, agreed_fee: 1000, status: "active" });
});

test("SMK-03 enroll through the three-step form and reconcile receipt and dues", async ({ run, page }) => {
  const g = await run.gym();
  const plan = await run.plan(g);
  await signIn(page, g.owner);
  await page.goto(route(g, "members?branchId=" + g.branch));
  await button(page, "Add member").click();
  await page.locator("#add-member-full-name").fill("Smoke Enrollee");
  const number = phone();
  await page.locator("#add-member-phone").fill(number);
  const branch = page.locator("#add-member-branch");
  if (await branch.count()) await branch.selectOption(g.branch);
  await button(page, "Continue").click();
  await page.locator("#add-member-plan").selectOption(plan);
  await button(page, "Continue").click();
  await page.getByText("Partial payment", { exact: true }).click();
  await page.locator("#add-member-amount-paid").fill("600");
  await page.locator('button[form="quick-enroll-form"]').click();
  await expect(page.getByText(/Smoke Enrollee has been added/)).toBeVisible();
  await expect(page.getByLabel("Member portal invite link")).toHaveCount(0);
  const m = await run.one("members", { gym_id: g.id, phone: number });
  expect(m.branch_id).toBe(g.branch);
  const ms = await run.one("memberships", { member_id: m.id });
  expect(ms).toMatchObject({ plan_id: plan, status: "active", agreed_fee: 1000 });
  const initial = await run.one("payments", { member_id: m.id });
  expect(initial).toMatchObject({ membership_id: ms.id, amount: 600, payment_status: "partial" });
  expect(await remaining(run, ms.id)).toBe(400);
  expect(await run.rows("invitations", { member_id: m.id })).toHaveLength(0);
  await profile(page, g, m.id);
  await balance(page, 400);
  await page.getByRole("tab", { name: /Payments/ }).click();
  await button(page, "Receipt").click();
  await receipt(page, initial.id, 600, 400);
});

test("SMK-04 paid early renewal preserves current eligibility and stacks dates", async ({ run, page }) => {
  const g = await run.gym();
  const plan = await run.plan(g);
  const old = await run.contract(g, plan, 1000);
  await signIn(page, g.owner);
  await profile(page, g, old.member);
  await renew(page, plan, 600);
  const rows = await run.rows("memberships", { member_id: old.member });
  expect(rows).toHaveLength(2);
  const current = rows.find(m => m.id === old.membership);
  const next = rows.find(m => m.id !== old.membership);
  expect(current).toMatchObject({ status: "active", start_date: old.start, end_date: old.end });
  expect(next).toMatchObject({ status: "active", start_date: shift(old.end, 1), end_date: shift(old.end, 30) });
  expect(await remaining(run, old.membership)).toBe(0);
  expect(await remaining(run, next.id)).toBe(400);
  const renewal = await run.one("payments", { membership_id: next.id });
  await receipt(page, renewal.id, 600, 400);
  expect(renewal).toMatchObject({ amount: 600, payment_status: "partial", payment_date: today() });
  await profile(page, g, old.member);
  await balance(page, 400);
});

test("SMK-05 settle the correct membership, prevent repeat payment and reject overpayment", async ({ run, page }) => {
  const g = await run.gym();
  const { member, membership } = await run.contract(g, await run.plan(g), 600);
  await signIn(page, g.owner);
  await profile(page, g, member);
  await balance(page, 400);
  const save = await paymentForm(page, 400);
  await save.dblclick();
  await expect(page.locator("#mp-pay-amount")).toHaveCount(0);
  await profile(page, g, member);
  await balance(page, 0);
  const posted = await run.one("payments", { membership_id: membership, payment_method: "upi" });
  expect(posted).toMatchObject({ amount: 400, payment_status: "paid", created_by: g.owner.id });
  expect(posted.idempotency_key).toBeTruthy();
  const payload = { ...target(g, member), membershipId: membership, amount: 400, paymentMethod: "upi",
    paymentDate: posted.payment_date, paymentStatus: "paid", idempotencyKey: posted.idempotency_key };
  const retry = await submit(page, "payment", payload);
  expect(retry).toMatchObject({ success: true, isDuplicate: true });
  expect(retry.paymentId).toBe(posted.id);
  await profile(page, g, member);
  await (await paymentForm(page, 1)).click();
  await expect(page.locator("#member-profile-payment-form")).toContainText(/exceeds known outstanding dues/i);
  expect(await run.rows("payments", { member_id: member })).toHaveLength(2);
  expect(await remaining(run, membership)).toBe(0);
});

test("SMK-06 staff check-in after renewal and duplicate check-in", async ({ run, page }) => {
  const g = await run.gym();
  const plan = await run.plan(g);
  const { member } = await run.contract(g, plan, 1000);
  const staff = await run.employee(g, "staff");
  await signIn(page, staff);
  await profile(page, g, member);
  await renew(page, plan, 0);
  const contracts = await run.rows("memberships", { member_id: member });
  expect(contracts).toHaveLength(2);
  expect(contracts.filter(c => c.status === "active" && c.start_date <= today() && c.end_date >= today())).toHaveLength(1);
  await page.goto(route(g, "attendance"));
  await page.getByLabel("Search attendance members by name or phone").fill("Smoke Member");
  await button(page, /^Check In$/i).click();
  await expect.poll(async () => (await run.rows("attendance", { member_id: member })).length).toBe(1);
  const check = await run.one("attendance", { member_id: member });
  expect(check).toMatchObject({ branch_id: g.branch, verified_by: staff.id, check_in_date: today(), check_in_method: "staff_manual" });
  expect(await submit(page, "attendance", target(g, member))).toMatchObject({ success: true, alreadyCheckedIn: true, checkInId: check.id });
  expect(await run.rows("attendance", { member_id: member })).toHaveLength(1);
});


const metric = (page: Page, grid: string, label: string) =>
  page.locator('[aria-label="' + grid + '"] > *').filter({ has: page.getByText(label, { exact: true }) });
const dashboard = (page: Page, label: string) => metric(page, "Dashboard key metrics", label);

// Read the amount span alone. Counts and trends are separate sibling elements.
async function expectAmount(card: Locator, amount: number) {
  const value = card.locator("span.tabular-nums");
  await expect(value).toBeVisible();
  await expect(value).toHaveText(new RegExp("^₹\\s*" + amount.toLocaleString("en-IN") + "(?:\\.00)?$"));
}

async function expenses(page: Page, g: Gym, amount: number) {
  await page.goto(route(g, "reports?tab=financial"));
  await expectAmount(metric(page, "Financial key metrics", "Total expenses"), amount);
  await page.goto(route(g, "expenses?branchId=" + g.branch));
  await expectAmount(metric(page, "Expense overview metrics", "Total Expenses"), amount);
}

test("SMK-07 expense entry, correction, void and totals", async ({ run, page }) => {
  const g = await run.gym();
  const manager = await run.employee(g, "manager");
  await signIn(page, manager);
  await page.goto(route(g, "expenses?branchId=" + g.branch));
  await button(page, "Add Expense").click();
  await page.locator("#expense-form-create-new-category").selectOption("rent");
  await page.locator("#expense-form-create-new-amount").fill("500");
  const branch = page.locator("select#expense-form-create-new-branch");
  if (await branch.count()) await branch.selectOption(g.branch);
  await page.locator("#expense-form-create-new-description").fill("Smoke rent " + run.tag);
  await button(page, "Save Expense").click();
  const total = metric(page, "Expense overview metrics", "Total Expenses");
  await expectAmount(total, 500);
  const expense = await run.one("expenses", { gym_id: g.id });
  expect(expense).toMatchObject({ amount: 500, branch_id: g.branch, created_by: manager.id, status: "recorded" });
  await button(page, /^Actions for /).click();
  await button(page, "Edit Expense").click();
  await page.locator('form[id^="expense-form-edit-"] input[id$="-amount"]').fill("550");
  await button(page, "Update Expense").click();
  await expectAmount(total, 550);
  expect(await run.one("expenses", { id: expense.id })).toMatchObject({ amount: 550, status: "recorded" });
  await page.goto(route(g, "dashboard"));
  await expectAmount(dashboard(page, "Revenue collected"), 0);
  await expenses(page, g, 550);
  await button(page, /^Actions for /).click();
  await button(page, "Delete Expense").click();
  await button(page, "Confirm Delete").click();
  await expectAmount(total, 0);
  expect(await run.one("expenses", { gym_id: g.id })).toMatchObject({
    id: expense.id, amount: 550, status: "voided", voided_at: expect.any(String), voided_by: manager.id,
  });
  await expenses(page, g, 0);
});

test("SMK-08 bulk assignment counts and repeated selection", async ({ run, page }) => {
  const g = await run.gym();
  const planId = await run.plan(g);
  const memberIds = [await run.member(g, "Smoke Alpha"), await run.member(g, "Smoke Bravo")];
  const startDate = today();
  await signIn(page, g.owner);
  await page.goto(route(g, "memberships?tab=unassigned&branchId=" + g.branch));
  await button(page, /Bulk assign \(2\)/).click();
  const modal = page.getByRole("dialog", { name: /Bulk Assign Membership Plan/ });
  await modal.locator("select").selectOption(planId);
  await modal.locator('input[type="date"]').fill(startDate);
  // The modal closes on success. Inspect just the action result from this form submission.
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "POST" && !!r.request().headers()["next-action"]),
    button(modal, /Assign to 2 Member/).click(),
  ]);
  expect(response.ok()).toBe(true);
  const line = (await response.text()).split("\n").find(l => /^[\da-f]+:\{.*"assignedCount":/.test(l));
  if (!line) throw Error("Bulk assignment returned no action counts");
  const result = JSON.parse(line.slice(line.indexOf(":") + 1));
  expect(result).toMatchObject({ success: true, assignedCount: 2, duplicateCount: 0, failedCount: 0, skippedMembers: [] });
  const before = await run.rows("memberships", { gym_id: g.id });
  expect(before.map(row => row.member_id).sort()).toEqual([...memberIds].sort());
  for (const row of before) expect(row).toMatchObject({ plan_id: planId, start_date: startDate, agreed_fee: 1000, status: "active" });
  const repeat = await submit(page, "bulk", { gymId: g.id, branchId: g.branch, memberIds, planId, startDate });
  expect(repeat).toMatchObject({ success: true, assignedCount: 0, duplicateCount: 0, failedCount: 0 });
  expect(repeat.skippedMembers.map((m: { memberId: string }) => m.memberId).sort()).toEqual([...memberIds].sort());
  for (const skip of repeat.skippedMembers) expect(skip.reason).toMatch(/^Overlaps with existing contract/);
  expect((await run.rows("memberships", { gym_id: g.id })).map(m => m.id).sort()).toEqual(before.map(m => m.id).sort());
});

const payment = (g: Gym, member: string, branchId = g.branch) => ({
  ...target(g, member), branchId, amount: 1, paymentDate: today(), paymentMethod: "cash", idempotencyKey: randomUUID(),
});
const branchDenied = { success: false, error: "Permission denied: No access to this branch" };

test("SMK-09 generate and accept staff link, enforce assigned branch", async ({ run, page }) => {
  const g = await run.gym();
  const west = await run.member(g, "Smoke West Member", g.other);
  const number = phone();
  const invitee = await run.user("invitee");
  await signIn(page, g.owner);
  await page.goto(route(g, "staff"));
  await button(page, /^Invite staff$/i).click();
  await page.locator("#invite-staff-email").fill(invitee.email);
  await page.locator("#invite-staff-phone").fill(number);
  await page.locator("#invite-staff-role").selectOption("staff");
  await page.getByRole("checkbox", { name: "Smoke West" }).uncheck();
  await expect(page.getByRole("checkbox", { name: "Smoke Central" })).toBeChecked();
  await button(page, "Generate Invitation Link").click();
  await expect(page.getByText("Invitation Link Generated!")).toBeVisible();
  const link = new URL(await button(page, "Copy invitation URL").locator("../span").innerText());
  if (link.origin !== local || !/^\/invite\/staff\/[\w-]+$/.test(link.pathname)) throw Error("Unsafe invitation destination");
  const invite = await run.one("invitations", { gym_id: g.id });
  expect(invite.status).toBe("pending");
  expect(invite.email).toBe(invitee.email);
  await signIn(page, invitee);
  await page.goto(local + link.pathname);
  await button(page, /Accept & Enter Workspace/).click();
  await page.waitForURL(local + route(g, "dashboard"));
  expect((await run.one("invitations", { id: invite.id })).status).toBe("accepted");
  expect((await run.one("profiles", { id: invitee.id })).id).toBe(invitee.id);
  const staff = await run.one("gym_users", { gym_id: g.id, user_id: invitee.id });
  expect(staff).toMatchObject({ role: "staff", status: "active" });
  expect((await run.one("user_branch_access", { gym_user_id: staff.id })).branch_id).toBe(g.branch);
  expect(await submit(page, "payment", payment(g, west, g.other))).toMatchObject(branchDenied);
  expect(await run.rows("payments", { gym_id: g.id })).toHaveLength(0);
});


test("SMK-10 reconcile dashboard metrics, unknown history and financial reports", async ({ run, page }) => {
  const g = await run.gym();
  const partner = await run.employee(g, "partner");
  const plan = await run.plan(g);
  const { member } = await run.contract(g, plan, 600);
  const historic = await run.member(g, "Imported History", g.branch, {
    imported_at: new Date().toISOString(), migration_row_id: randomUUID(),
  });
  await run.insert("memberships", { gym_id: g.id, branch_id: g.branch, member_id: historic, plan_id: plan,
    start_date: shift(today(), -60), end_date: shift(today(), -31), status: "expired",
    is_imported: true, agreed_fee: 800, opening_paid_amount: null, opening_due_amount: null });
  await run.insert("expenses", { gym_id: g.id, branch_id: g.branch, amount: 550, category: "rent",
    expense_date: today(), payment_method: "cash", status: "recorded", created_by: g.owner.id });
  await signIn(page, partner);
  expect(await submit(page, "attendance", target(g, member))).toMatchObject({ success: true, alreadyCheckedIn: false });
  await profile(page, g, historic);
  await expect(page.getByText("Opening balance not recorded", { exact: true })).toBeVisible();

  const scope = { gym_id: g.id };
  const members = await run.rows("members", scope);
  const contracts = await run.rows("memberships", scope);
  const payments = (await run.rows("payments", scope)).filter(p => ["paid", "partial"].includes(p.payment_status));
  const spending = await run.rows("expenses", scope);
  const attendance = await run.rows("attendance", { ...scope, check_in_date: today() });
  const month = today().slice(0, 7);
  const active = members.filter(m => m.status === "active").length;
  const collected = payments.filter(p => p.payment_date.startsWith(month)).reduce((sum, p) => sum + Number(p.amount), 0);
  const outgoings = spending.filter(e => e.status === "recorded" && e.expense_date.startsWith(month))
    .reduce((sum, e) => sum + Number(e.amount), 0);
  const due = contracts.reduce((sum, c) => {
    if (c.is_imported && c.opening_paid_amount == null && c.opening_due_amount == null) return sum;
    const paid = payments.filter(p => p.membership_id === c.id).reduce((n, p) => n + Number(p.amount), 0);
    return sum + Math.max(0, Number(c.agreed_fee) - paid);
  }, 0);
  expect([members.length, active, collected, due, outgoings, attendance.length]).toEqual([2, 2, 600, 400, 550, 1]);
  await page.goto(route(g, "dashboard"));
  await expect(dashboard(page, "Active members").getByText(String(active), { exact: true })).toBeVisible();
  await expectAmount(dashboard(page, "Revenue collected"), collected);
  await expectAmount(dashboard(page, "Pending dues"), due);
  await expect(dashboard(page, "Today's attendance").getByText(String(attendance.length), { exact: true })).toBeVisible();
  await expenses(page, g, outgoings);
});

test("SMK-10b interrupted financial reads must not display confirmed balances", async ({ run, page }) => {
  const g = await run.gym();
  await run.contract(g, await run.plan(g), 600);
  await signIn(page, g.owner);
  const offset = readFileSync(failureLog, "utf8").length;
  writeFileSync(faultFile, g.id);
  try {
    await page.goto(route(g, "dashboard"));
    await expect(page.getByText(/Some dashboard metrics could not be loaded/)).toBeVisible();
    expect(readFileSync(failureLog, "utf8").slice(offset)).toContain("intentional read outage");
    await expect(dashboard(page, "Active members")).toBeVisible();
    for (const label of ["Revenue collected", "Pending dues"]) {
      await expect.soft(dashboard(page, label).filter({ hasText: /₹\s*\d|All balances settled/ })).toHaveCount(0);
    }
  } finally {
    writeFileSync(faultFile, "");
  }
});

test("CORE assigned manager sees only assigned expenses and cannot open owner settings", async ({ run, page }) => {
  console.log("CORE fixture marker", run.tag);
  const g = await run.gym();
  const manager = await run.employee(g, "manager");
  const privateNote = "Other-branch-" + run.tag;
  const expense = { gymId: g.id, expenseDate: today(), category: "rent", paymentMethod: "cash" };
  await signIn(page, g.owner);
  for (const [branchId, amount, description] of [[g.branch, 500, "Central"], [g.other, 750, privateNote]] as const) {
    const result = await submit(page, "expense", { ...expense, branchId, amount, description, idempotencyKey: randomUUID() });
    expect(result.success).toBe(true);
    expect(await run.one("expenses", { id: result.expenseId })).toMatchObject({ branch_id: branchId, amount, description });
  }
  await page.goto(route(g, "expenses?branchId=all"));
  await expectAmount(metric(page, "Expense overview metrics", "Total Expenses"), 1250);
  await signIn(page, manager);
  expect(await submit(page, "expense", {
    ...expense, branchId: g.other, amount: 900, idempotencyKey: randomUUID(),
  })).toMatchObject(branchDenied);
  expect(await run.rows("expenses", { gym_id: g.id })).toHaveLength(2);
  await page.goto(route(g, "settings"));
  await expect(page).toHaveURL(local + route(g, "dashboard"));
  for (const branch of ["all", g.other]) {
    const response = await page.goto(route(g, "expenses?branchId=" + branch));
    expect(response?.status()).toBe(200);
    await expectAmount(metric(page, "Expense overview metrics", "Total Expenses"), 500);
    expect((await response!.text()).includes(privateNote)).toBe(false);
  }
});

for (const role of ["staff", "trainer", "unassigned manager", "suspended staff", "foreign owner"] as const) {
  test("SMK-11 reject unauthorized access by " + role, async ({ run, page }) => {
    const g = await run.gym();
    const { member, membership } = await run.contract(g, await run.plan(g));
    const charge = { ...payment(g, member), membershipId: membership };
    const expense = { gymId: g.id, branchId: g.branch, expenseDate: today(), amount: 500,
      category: "rent", paymentMethod: "cash", idempotencyKey: randomUUID() };
    if (role === "staff" || role === "trainer") {
      await signIn(page, await run.employee(g, role));
      if (role === "staff") {
        await page.goto(route(g, "reports?tab=financial"));
        await expect(page).toHaveURL(local + route(g, "attendance"));
        await page.goto(route(g, "payments"));
        await expect(page.getByText(/Gym-wide payment ledger history and approval queues require Manager/)).toBeVisible();
      } else {
        expect(await submit(page, "payment", charge)).toMatchObject({
          success: false, error: "Permission denied: Missing required capability 'payments:record'",
        });
      }
      expect(await submit(page, "expense", expense)).toMatchObject({
        success: false, error: "Permission denied: Missing required capability 'expenses:manage'",
      });
    } else if (role === "unassigned manager") {
      await signIn(page, await run.employee(g, "manager", "unassigned"));
      expect(await submit(page, "payment", charge)).toMatchObject(branchDenied);
      expect(await submit(page, "expense", expense)).toMatchObject(branchDenied);
    } else if (role === "suspended staff") {
      const path = route(g, "payments");
      const suspended = await run.employee(g, "staff", "suspended");
      await signIn(page, suspended, path, true);
      await page.goto(path);
      await page.waitForURL(url => url.origin === local && url.pathname === "/login" && url.searchParams.get("redirect") === path);
      await expect(page.locator("#login-email")).toBeVisible();
      // An active second workspace provides a real session. The suspension must
      // still prevent actions in the original workspace.
      const second = await run.gym("foreign");
      await run.insert("gym_users", { gym_id: second.id, user_id: suspended.id, role: "staff", status: "active" });
      await signIn(page, suspended);
      const denied = await submit(page, "payment", charge);
      expect(denied.success).toBe(false);
      expect(["Account is suspended", "Gym workspace not found", "No staff access to this gym workspace"]).toContain(denied.error);
      expect(await run.rows("payments", { gym_id: second.id })).toHaveLength(0);
    } else {
      const foreign = await run.gym("foreign");
      await signIn(page, foreign.owner);
      const denied = await submit(page, "payment", charge);
      expect(denied.success).toBe(false);
      expect(["Gym workspace not found", "No staff access to this gym workspace"]).toContain(denied.error);
      expect(await run.rows("payments", { gym_id: foreign.id })).toHaveLength(0);
    }
    expect(await run.rows("payments", { gym_id: g.id })).toHaveLength(0);
    expect(await run.rows("expenses", { gym_id: g.id })).toHaveLength(0);
    expect(await remaining(run, membership)).toBe(1000);
  });
}

test("SMK-12 member invites, claiming and UPI claims disabled, staff UPI collection enabled", async ({ run, page }) => {
  const g = await run.gym();
  const staff = await run.employee(g, "staff");
  const user = await run.user("portal");
  await run.insert("profiles", { id: user.id, full_name: "Smoke Portal" });
  const linked = await run.member(g, "Smoke Portal", g.branch, { user_id: user.id });
  const { member, membership } = await run.contract(g, await run.plan(g));
  await signIn(page, g.owner);
  expect(await submit(page, "invite", { gymId: g.id, memberId: member })).toMatchObject({
    success: false, disabled: true, error: expect.stringMatching(/^Member portal invitations are temporarily disabled/),
  });
  await signIn(page, user);
  await page.goto("/invite/member/smoke-disabled");
  await expect(page.getByText("Member Portal Invites Unavailable")).toBeVisible();
  expect(await submit(page, "claim", randomUUID())).toMatchObject({
    success: false, disabled: true, error: expect.stringMatching(/^Member portal claim links are temporarily disabled/),
  });
  expect(await submit(page, "upi", { ...target(g, linked), amount: 100, utrRef: run.tag, idempotencyKey: randomUUID() }))
    .toMatchObject({ success: false, disabled: true, error: expect.stringMatching(/^Online UPI payment claims are temporarily unavailable/) });
  expect(await run.rows("invitations", { gym_id: g.id })).toHaveLength(0);
  expect(await run.rows("payments", { gym_id: g.id })).toHaveLength(0);
  expect((await run.one("members", { id: member })).user_id).toBeNull();
  expect((await run.one("members", { id: linked })).user_id).toBe(user.id);

  await signIn(page, staff);
  await profile(page, g, member);
  await (await paymentForm(page, 1000)).click();
  await expect(page.locator("#mp-pay-amount")).toHaveCount(0);
  expect(await run.one("payments", { gym_id: g.id })).toMatchObject({
    membership_id: membership, amount: 1000, payment_method: "upi", payment_status: "paid", created_by: staff.id,
  });
  expect(await remaining(run, membership)).toBe(0);
});
