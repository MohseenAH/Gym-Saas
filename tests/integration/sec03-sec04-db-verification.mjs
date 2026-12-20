/**
 * GymApra V2 — SEC-03.2 & SEC-04 Executable Database Integration Test Harness
 *
 * Runs against an ISOLATED test Supabase project using real `anon` and `authenticated`
 * JWT sessions (NOT SQL Editor / service_role for test assertions).
 *
 * Required environment variables:
 *   TEST_SUPABASE_URL="https://<isolated-ref>.supabase.co"
 *   TEST_SUPABASE_ANON_KEY="<anon-key>"
 *   TEST_SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
 *   CONFIRM_ISOLATED_TEST_PROJECT="YES_ISOLATED_TEST_DB"
 */

import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import {
  assertStagingEnvironment,
  createStagingOriginPinnedFetch,
} from "../helpers/staging-env.mjs";

let SUPABASE_URL;
let ANON_KEY;
let SERVICE_KEY;
try {
  const verified = assertStagingEnvironment({
    vars: process.env,
    stagingFile: null,
    requireServiceKey: true,
    approvalEnv: "GYMAPRA_SEC03_04_APPROVED",
    allowedApprovalValues: ["YES_STAGING_SEC03_04", "YES_STAGING_HOSTED_TESTS"],
  });
  SUPABASE_URL = verified.supabaseUrl;
  ANON_KEY = verified.anonKey;
  SERVICE_KEY = verified.serviceKey;
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}

const pinnedFetch = createStagingOriginPinnedFetch();
const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { fetch: pinnedFetch },
});

const createdUserIds = [];
const createdAccountIds = [];
const createdGymIds = [];

function mustSucceed(res, label) {
  if (res.error) {
    throw new Error(`Fixture failure [${label}]: ${res.error.code || ""} ${res.error.message}`);
  }
  if (!res.data) {
    throw new Error(`Fixture failure [${label}]: empty data`);
  }
  assert.notEqual(res.data.success, false, label + ": rejected operation");
  return res.data;
}

function assertDomainRejection(res, label, expectedCode) {
  assert.ok(res.error, `${label}: expected error, got success`);
  const code = res.error.code || "";
  const msg = res.error.message || "";
  assert.notEqual(code, "PGRST202", `${label}: RPC missing (PGRST202)`);
  assert.notEqual(code, "42883", `${label}: Postgres function missing (42883)`);
  assert.notEqual(code, "40P01", `${label}: unexpected deadlock (40P01)`);
  assert.ok(!/fetch failed|ECONNREFUSED|ETIMEDOUT/i.test(msg), `${label}: network failure: ${msg}`);
  assert.ok(expectedCode, label + ": SQLSTATE required");
  assert.equal(code, expectedCode, `${label}: expected SQLSTATE ${expectedCode}, got ${code} (${msg})`);
}

function assertDuesRace(responses, label) {
  const failures = responses.filter((res) => res.error);
  assert.equal(failures.length, 1, label);
  assertDomainRejection(failures[0], label, "22023");
  assert.match(failures[0].error.message, /exceeds known outstanding dues/i);
  const winner = mustSucceed(responses.find((res) => !res.error), label);
  assert.equal(winner.success, true);
  assert.ok(winner.payment_id || winner.approved === true, label);
}

async function createAuthedUser(label, createProfile = true) {
  const email = `sec-test-${label}-${randomUUID().slice(0, 8)}@gymapra-test.local`;
  const password = `TestPass!${randomUUID()}`;
  const created = mustSucceed(
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: `Test ${label}` },
    }),
    `createUser:${label}`
  );
  createdUserIds.push(created.user.id);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: pinnedFetch },
  });
  mustSucceed(await client.auth.signInWithPassword({ email, password }), `signIn:${label}`);
  if (createProfile) {
    // auth.users has no automatic public.profiles creation trigger in the verified baseline.
    // Create the required profile as the signed-in user, not via a privileged test assertion.
    mustSucceed(
      await client.from("profiles").upsert({ id: created.user.id, full_name: `Test ${label}` }, { onConflict: "id" }).select("id").single(),
      `profile:${label}`
    );
  }
  return { userId: created.user.id, email, client };
}

const results = { passed: 0, failed: 0 };
async function runTest(name, fn) {
  try {
    await fn();
    results.passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    results.failed += 1;
    console.error(`FAIL: ${name} ->`, err?.message || err);
  }
}

async function main() {
  const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: pinnedFetch },
  });

  // --- Provision Two Independent Gyms + All Roles ---
  const owner1 = await createAuthedUser("owner1");
  const partner1 = await createAuthedUser("partner1");
  const assignedMgr1 = await createAuthedUser("assigned_mgr1");
  const unassignedMgr1 = await createAuthedUser("unassigned_mgr1");
  const staff1 = await createAuthedUser("staff1");
  const trainer1 = await createAuthedUser("trainer1");
  const suspended1 = await createAuthedUser("suspended1");
  const memberUser1 = await createAuthedUser("member1");
  const owner2 = await createAuthedUser("owner2");

  const g1 = mustSucceed(
    await owner1.client.rpc("onboard_workspace_v1", {
      p_full_name: "Owner One",
      p_gym_name: "SEC Test Gym 1",
      p_phone: "9876543210",
      p_branch_name: "Main Branch",
      p_code: null,
    }),
    "onboard:gym1"
  );
  createdAccountIds.push(g1.account_id);
  createdGymIds.push(g1.gym_id);
  const gym1Id = g1.gym_id;
  const branchAId = g1.branch_id;

  const g2 = mustSucceed(
    await owner2.client.rpc("onboard_workspace_v1", {
      p_full_name: "Owner Two",
      p_gym_name: "SEC Test Gym 2",
      p_phone: "9876543211",
      p_branch_name: "Main Branch",
      p_code: null,
    }),
    "onboard:gym2"
  );
  createdAccountIds.push(g2.account_id);
  createdGymIds.push(g2.gym_id);

  const branchB = mustSucceed(
    await owner1.client.from("branches").insert({ gym_id: gym1Id, name: "Branch B" }).select("id").single(),
    "branchB"
  );
  const branchBId = branchB.id;

  const planA = mustSucceed(
    await owner1.client
      .from("membership_plans")
      .insert({ branch_id: branchAId, name: "Monthly 1000", duration_days: 30, price: 1000 })
      .select("id")
      .single(),
    "planA"
  );
  const planAId = planA.id;

  const planB = mustSucceed(
    await owner1.client
      .from("membership_plans")
      .insert({ branch_id: branchBId, name: "Branch B 1500", duration_days: 30, price: 1500 })
      .select("id")
      .single(),
    "planB"
  );
  const planBId = planB.id;

  for (const [u, role, status, branches] of [
    [partner1, "partner", "active", []],
    [assignedMgr1, "manager", "active", [branchAId]],
    [unassignedMgr1, "manager", "active", []],
    [staff1, "staff", "active", [branchAId]],
    [trainer1, "trainer", "active", [branchAId]],
    [suspended1, "manager", "suspended", [branchAId]],
  ]) {
    const gu = mustSucceed(
      await admin
        .from("gym_users")
        .insert({ gym_id: gym1Id, user_id: u.userId, role, status })
        .select("id")
        .single(),
      `gym_user:${role}`
    );
    for (const bId of branches) {
      mustSucceed(
        await admin.from("user_branch_access").insert({ gym_user_id: gu.id, branch_id: bId }).select("id").single(),
        `uba:${role}`
      );
    }
  }

  const memberRow = mustSucceed(
    await owner1.client
      .from("members")
      .insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Real Member", phone: "9876500001" })
      .select("id")
      .single(),
    "memberA"
  );
  const memberAId = memberRow.id;
  mustSucceed(await admin.from("members").update({ user_id: memberUser1.userId }).eq("id", memberAId).select("id").single(), "linkMember");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const assignRes = mustSucceed(
    await staff1.client.rpc("assign_membership_v1", {
      p_gym_id: gym1Id,
      p_branch_id: branchAId,
      p_member_id: memberAId,
      p_plan_id: planAId,
      p_start_date: today,
      p_amount_paid: 0,
    }),
    "assignMembershipA"
  );
  const membershipAId = assignRes.membership_id;

  // --- Regression Tests ---
  await runTest("1. Unauthorized members.user_id assignment/update blocked", async () => {
    assertDomainRejection(
      await staff1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Hijack", phone: "9876500002", user_id: owner2.userId }),
      "direct user_id insert", "42501"
    );
    assertDomainRejection(
      await staff1.client.from("members").update({ user_id: owner2.userId }).eq("id", memberAId),
      "direct user_id update", "42501"
    );
    const persisted = mustSucceed(await admin.from("members").select("user_id").eq("id", memberAId).single(), "read persisted");
    assert.equal(persisted.user_id, memberUser1.userId);
  });

  await runTest("2. Direct memberships mutation and fabricated opening balances blocked", async () => {
    assertDomainRejection(
      await staff1.client.from("memberships").update({ agreed_fee: 1 }).eq("id", membershipAId),
      "direct membership update", "42501"
    );
    assertDomainRejection(
      await staff1.client.from("memberships").insert({
        gym_id: gym1Id, branch_id: branchAId, member_id: memberAId, plan_id: planAId,
        start_date: today, end_date: today, status: "active", agreed_fee: 1000, opening_paid_amount: 1000,
      }),
      "direct membership insert", "42501"
    );
  });

  await runTest("3. Unauthorized cancel/freeze denied for staff, trainer, suspended, unassigned, and cross-gym owner", async () => {
    for (const [label, client] of [
      ["staff", staff1.client],
      ["trainer", trainer1.client],
      ["suspended", suspended1.client],
      ["unassigned_mgr", unassignedMgr1.client],
      ["owner2", owner2.client],
    ]) {
      assertDomainRejection(
        await client.rpc("manage_membership_v1", { p_gym_id: gym1Id, p_membership_id: membershipAId, p_action: "cancel" }),
        label, "42501"
      );
    }
  });

  await runTest("4. Payment rejection restricted to pending claims + NULL/invalid actions rejected", async () => {
    assertDomainRejection(
      await assignedMgr1.client.rpc("verify_or_reject_payment_v1", { p_gym_id: gym1Id, p_payment_id: randomUUID(), p_action: null }),
      "null action", "22023"
    );
    const pend = mustSucceed(
      await staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 300, p_payment_method: "upi", p_payment_status: "pending", p_payment_date: today,
      }),
      "pending claim"
    );
    const rej = mustSucceed(
      await assignedMgr1.client.rpc("verify_or_reject_payment_v1", {
        p_gym_id: gym1Id, p_payment_id: pend.payment_id, p_action: "reject", p_rejection_reason: "Invalid UTR",
      }),
      "reject pending"
    );
    assert.equal(rej.rejected, true);
    const payRow = mustSucceed(await admin.from("payments").select("payment_status, verified_by, verified_at").eq("id", pend.payment_id).single(), "read payRow");
    assert.equal(payRow.payment_status, "rejected");
    assert.equal(payRow.verified_by, assignedMgr1.userId);
    assert.ok(payRow.verified_at);
  });

  await runTest("5. Simultaneous payment recording & simultaneous pending approvals serialize without overcollection", async () => {
    // Remaining due is ₹1000. Record ₹600 + ₹600 concurrently -> exactly 1 succeeds.
    const [r1, r2] = await Promise.all([
      staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 600, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "conc-rec-1",
      }),
      staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 600, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "conc-rec-2",
      }),
    ]);
    assertDuesRace([r1, r2], "record vs record");

    // Remaining due is ₹400. Create two pending ₹300 claims: race concurrent approvals,
    // and separately race record(₹200) vs approve(₹300).
    const pend300 = mustSucceed(
      await staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 300, p_payment_method: "upi", p_payment_status: "pending", p_payment_date: today, p_idempotency_key: "conc-pend-300",
      }),
      "pending 300"
    );
    const p2 = await staff1.client.rpc("record_payment_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
      p_amount: 300, p_payment_method: "upi", p_payment_status: "pending", p_payment_date: today, p_idempotency_key: "conc-pend-300b",
    });
    assert.ifError(p2.error);

    // Concurrent pending approvals against ₹400 remaining due -> only 1 succeeds
    const [ap1, ap2] = await Promise.all([
      assignedMgr1.client.rpc("verify_or_reject_payment_v1", { p_gym_id: gym1Id, p_payment_id: pend300.payment_id, p_action: "approve" }),
      assignedMgr1.client.rpc("verify_or_reject_payment_v1", { p_gym_id: gym1Id, p_payment_id: p2.data.payment_id, p_action: "approve" }),
    ]);
    assertDuesRace([ap1, ap2], "approve vs approve");

    // Remaining due is now ₹100. Create pending ₹100 and race record(₹100) vs approve(₹100)
    const pend100 = mustSucceed(
      await staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 100, p_payment_method: "upi", p_payment_status: "pending", p_payment_date: today, p_idempotency_key: "conc-pend-100",
      }),
      "pending 100"
    );
    const [recRace, appRace] = await Promise.all([
      staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 100, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "conc-race-100",
      }),
      assignedMgr1.client.rpc("verify_or_reject_payment_v1", { p_gym_id: gym1Id, p_payment_id: pend100.payment_id, p_action: "approve" }),
    ]);
    assertDuesRace([recRace, appRace], "record vs approve");
  });

  await runTest("5b. update_membership_v1 change_plan allowed for manager/owner, denied for staff, and respects trigger", async () => {
    const planA2 = mustSucceed(
      await owner1.client.from("membership_plans").insert({ branch_id: branchAId, name: "Plan 1200", duration_days: 60, price: 1200 }).select("id").single(),
      "planA2"
    );
    const staffPlanRes = await staff1.client.rpc("update_membership_v1", {
      p_gym_id: gym1Id, p_membership_id: membershipAId, p_operation: "change_plan", p_new_plan_id: planA2.id,
    });
    assertDomainRejection(staffPlanRes, "staff change_plan", "42501");

    const mgrPlanRes = mustSucceed(
      await assignedMgr1.client.rpc("update_membership_v1", {
        p_gym_id: gym1Id, p_membership_id: membershipAId, p_operation: "change_plan", p_new_plan_id: planA2.id,
      }),
      "manager change_plan"
    );
    assert.equal(mgrPlanRes.success, true);
    const msCheck = mustSucceed(await admin.from("memberships").select("plan_id, agreed_fee").eq("id", membershipAId).single(), "read msCheck");
    assert.equal(msCheck.plan_id, planA2.id);
    assert.equal(Number(msCheck.agreed_fee), 1200);
  });

  await runTest("5c. Confirmed imported opening dues with NULL opening_paid_amount enforced (not coerced to 0)", async () => {
    const impWithNullPaid = [{
      row_id: randomUUID(),
      full_name: "Imported Null Paid",
      phone: "9876500066",
      joining_date: today,
      plan_id: planAId,
      start_date: today,
      end_date: today,
      agreed_fee: "1000",
      opening_due_amount: "300",
    }];
    const impRes = mustSucceed(
      await owner1.client.rpc("quick_import_members_v1", { p_gym_id: gym1Id, p_branch_id: branchAId, p_rows: impWithNullPaid }),
      "owner quick_import_members_v1"
    );
    assert.equal(impRes[0].status, "imported");
    const importedMemberId = impRes[0].member_id;
    const impMs = mustSucceed(await admin.from("memberships").select("id, opening_due_amount, opening_paid_amount").eq("member_id", importedMemberId).single(), "read impMs");
    assert.equal(Number(impMs.opening_due_amount), 300);
    assert.equal(impMs.opening_paid_amount, null);

    // Paying ₹301 against confirmed ₹300 opening due must fail even though agreed_fee=1000
    const overPay = await staff1.client.rpc("record_payment_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: importedMemberId, p_membership_id: impMs.id,
      p_amount: 301, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today,
    });
    assertDomainRejection(overPay, "cannot treat NULL opening_paid as 0", "22023");
  });

  await runTest("5d. assign_membership_v1 operation-level idempotency (even at zero payment) & renewal", async () => {
    const memZero = mustSucceed(
      await owner1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Zero Assign", phone: "9876500055" }).select("id").single(),
      "memberZero"
    );
    const futureDate = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
    const a1 = mustSucceed(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memZero.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: "assign-op-zero-1",
      }),
      "assign zero first"
    );
    const a2 = mustSucceed(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memZero.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: "assign-op-zero-1",
      }),
      "assign zero retry"
    );
    assert.equal(a1.membership_id, a2.membership_id);
    assert.equal(a2.is_duplicate, true);

    const mismatch = await staff1.client.rpc("assign_membership_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memZero.id, p_plan_id: planAId,
      p_start_date: futureDate, p_amount_paid: 0, p_idempotency_key: "assign-op-zero-1",
    });
    assertDomainRejection(mismatch, "assign idempotency mismatch", "23505");

    // Renewal after current end date succeeds; same-gym cross-branch assign rejected
    const renew = mustSucceed(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memZero.id, p_plan_id: planAId,
        p_start_date: futureDate, p_amount_paid: 1000, p_idempotency_key: "renew-zero-1",
      }),
      "renewal"
    );
    assert.ok(renew.membership_id);
    assertDomainRejection(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchBId, p_member_id: memZero.id, p_plan_id: planBId, p_start_date: futureDate,
      }),
      "same-gym cross-branch assign", "42501"
    );
  });

  await runTest("6. Concurrent identical idempotency requests & payload conflict check", async () => {
    const [i1, i2] = await Promise.all([
      staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 50, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "idem-concurrent-50",
      }),
      staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 50, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "idem-concurrent-50",
      }),
    ]);
    assert.ifError(i1.error);
    assert.ifError(i2.error);
    assert.equal(i1.data.payment_id, i2.data.payment_id);
    assert.equal([i1.data.is_duplicate, i2.data.is_duplicate].filter(Boolean).length, 1);

    assertDomainRejection(
      await staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: memberAId, p_membership_id: membershipAId,
        p_amount: 40, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "idem-concurrent-50",
      }),
      "idempotency payload mismatch", "23505"
    );
  });

  await runTest("7. Quick Migration auth & actual imported row verification", async () => {
    const validRows = [{
      row_id: randomUUID(),
      full_name: "Imported Member",
      phone: "9876500088",
      joining_date: today,
      plan_id: planAId,
      start_date: today,
      end_date: today,
      agreed_fee: "800",
      opening_paid_amount: "500",
      opening_due_amount: "300",
    }];
    assertDomainRejection(await partner1.client.rpc("quick_import_members_v1", { p_gym_id: gym1Id, p_branch_id: branchAId, p_rows: validRows }), "partner import", "42501");
    assertDomainRejection(await unassignedMgr1.client.rpc("quick_import_members_v1", { p_gym_id: gym1Id, p_branch_id: branchAId, p_rows: validRows }), "unassigned mgr import", "42501");

    const impRes = mustSucceed(
      await assignedMgr1.client.rpc("quick_import_members_v1", { p_gym_id: gym1Id, p_branch_id: branchAId, p_rows: validRows }),
      "assignedMgr import"
    );
    assert.equal(impRes[0].status, "imported");
    const impMember = mustSucceed(await admin.from("members").select("id, imported_at").eq("id", impRes[0].member_id).single(), "read impMember");
    assert.ok(impMember.imported_at);
  });

  await runTest("8. Quick Enrollment + rollback on failure (zero partial rows)", async () => {
    const phone = "9876500077";
    assertDomainRejection(
      await staff1.client.rpc("quick_enroll_member_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_full_name: "Rollback Test", p_phone: phone,
        p_plan_id: planBId, p_start_date: today, p_amount_paid: 100, p_payment_idempotency_key: "rb-1",
      }),
      "cross-branch plan must roll back member insert", "22023"
    );
    const leak = mustSucceed(await admin.from("members").select("id").eq("gym_id", gym1Id).eq("phone", phone), "read leak");
    assert.equal(leak.length, 0, "Failed enrollment must leave zero partial members");

    const okEnroll = mustSucceed(
      await staff1.client.rpc("quick_enroll_member_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_full_name: "Valid Enroll", p_phone: phone,
        p_plan_id: planAId, p_start_date: today, p_amount_paid: 500, p_payment_idempotency_key: "enroll-ok-1",
      }),
      "quick_enroll_member_v1"
    );
    assert.equal(okEnroll.pending_dues, 500);
  });

  await runTest("9. Concurrent member self-check-in & lifecycle transition guard", async () => {
    const [c1, c2] = await Promise.all([
      memberUser1.client.rpc("member_self_checkin_v1", { p_gym_id: gym1Id }),
      memberUser1.client.rpc("member_self_checkin_v1", { p_gym_id: gym1Id }),
    ]);
    assert.equal(c1.data.success, true);
    assert.equal(c2.data.success, true);
    assert.equal([c1.data.already_checked_in, c2.data.already_checked_in].filter(Boolean).length, 1);

    mustSucceed(await assignedMgr1.client.rpc("manage_membership_v1", { p_gym_id: gym1Id, p_membership_id: membershipAId, p_action: "cancel" }), "cancel");
    assertDomainRejection(
      await owner1.client.rpc("manage_membership_v1", { p_gym_id: gym1Id, p_membership_id: membershipAId, p_action: "unfreeze" }),
      "reactivate cancelled", "22023"
    );
  });

  await runTest("10. Expense create, edit, void, and anonymous denial", async () => {
    const exp = mustSucceed(
      await assignedMgr1.client.rpc("create_expense_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_category: "rent", p_amount: 500, p_expense_date: today, p_idempotency_key: "exp-1",
      }),
      "create_expense"
    );
    mustSucceed(
      await assignedMgr1.client.rpc("update_expense_v1", {
        p_gym_id: gym1Id, p_expense_id: exp.expense_id, p_branch_id: branchAId,
        p_category: "rent", p_amount: 550, p_expense_date: today, p_payment_method: "cash",
      }),
      "update_expense"
    );
    mustSucceed(
      await assignedMgr1.client.rpc("void_expense_v1", { p_gym_id: gym1Id, p_expense_id: exp.expense_id, p_reason: "Void test" }),
      "void_expense"
    );
    assertDomainRejection(await anonClient.from("members").select("id"), "anonymous member read", "42501");
  });

  await runTest("11. Early renewal preserves active eligibility (staff & self check-in), stacks cleanly & enforces idempotency", async () => {
    const earlyMemberUser = await createAuthedUser("early_member");
    const renewMem = mustSucceed(
      await owner1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Early Renew Member", phone: "9876500044" }).select("id").single(),
      "renewMem"
    );
    mustSucceed(
      await admin.from("members").update({ user_id: earlyMemberUser.userId }).eq("id", renewMem.id).select("id").single(),
      "link earlyMemberUser"
    );
    const initialAssign = mustSucceed(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: "r1-init-assign",
      }),
      "initial assign for renewal"
    );
    const initialEnd = new Date(`${initialAssign.end_date}T00:00:00Z`);
    const expectedStackedStart = new Date(initialEnd.getTime() + 86400000).toISOString().slice(0, 10);

    const r1 = mustSucceed(
      await staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id, p_plan_id: planAId,
        p_discount: 100, p_amount_paid: 0, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "r1-zero-idem",
      }),
      "renew_membership_v1 zero-pay"
    );
    assert.equal(r1.success, true);
    assert.equal(r1.is_duplicate, false);
    assert.equal(r1.payment_id, null);
    assert.equal(r1.start_date, expectedStackedStart);
    assert.equal(r1.stacked, true);

    // Original contract remains 'active' so eligibility continues uninterrupted through its end_date
    const oldRow = mustSucceed(await admin.from("memberships").select("status").eq("id", initialAssign.membership_id).single(), "read oldRow");
    assert.equal(oldRow.status, "active");

    // Both ordinary staff check-in and member self-check-in succeed today
    const staffCheck = mustSucceed(
      await staff1.client.rpc("quick_manual_checkin_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id, p_is_override: false,
      }),
      "staff check-in after early renewal"
    );
    assert.equal(staffCheck.success, true);

    const selfCheck = mustSucceed(
      await earlyMemberUser.client.rpc("member_self_checkin_v1", { p_gym_id: gym1Id, p_member_id: renewMem.id }),
      "member self check-in after early renewal"
    );
    assert.equal(selfCheck.success, true);
    assert.equal(staffCheck.already_checked_in, false);
    assert.equal(selfCheck.already_checked_in, true);
    assert.ok(staffCheck.check_in_id);
    assert.equal(selfCheck.check_in_id, staffCheck.check_in_id);

    // Second stacked renewal stacks cleanly after r1.end_date without overlap
    const r1End = new Date(`${r1.end_date}T00:00:00Z`);
    const expectedSecondStart = new Date(r1End.getTime() + 86400000).toISOString().slice(0, 10);
    const r2 = mustSucceed(
      await staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id, p_plan_id: planAId,
        p_discount: 0, p_amount_paid: 0, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "r1-second-stack",
      }),
      "second stacked renewal"
    );
    assert.equal(r2.start_date, expectedSecondStart);
    assert.equal(r2.stacked, true);
    const contracts = mustSucceed(
      await owner1.client.from("memberships").select("id, start_date, end_date, status")
        .eq("member_id", renewMem.id).order("start_date"), "stacked dates"
    );
    assert.deepEqual(contracts.map((ms) => ms.id), [initialAssign.membership_id, r1.membership_id, r2.membership_id]);
    assert.ok(contracts.every((ms) => ms.status === "active"));
    assert.deepEqual(contracts.map((ms) => ms.start_date), [today, expectedStackedStart, expectedSecondStart]);
    assert.deepEqual(contracts.map((ms) => ms.end_date), [initialAssign.end_date, r1.end_date, r2.end_date]);

    // A later payment on a zero-pay contract does not belong to its original receipt.
    mustSucceed(await staff1.client.rpc("record_payment_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id,
      p_membership_id: r1.membership_id, p_amount: 10, p_idempotency_key: "r1-later-payment",
    }), "later payment");

    // Identical retry & conflicting reuse
    const r1Dup = mustSucceed(
      await staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id, p_plan_id: planAId,
        p_discount: 100, p_amount_paid: 0, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "r1-zero-idem",
      }),
      "renew_membership_v1 zero-pay retry"
    );
    assert.equal(r1Dup.is_duplicate, true);
    assert.equal(r1Dup.membership_id, r1.membership_id);
    assert.equal(r1Dup.payment_id, null);

    const conflict = await staff1.client.rpc("renew_membership_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id, p_plan_id: planAId,
      p_discount: 50, p_amount_paid: 0, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "r1-zero-idem",
    });
    assertDomainRejection(conflict, "renew idempotency conflict", "23505");

    // Missing idempotency key rejected
    const missingKey = await staff1.client.rpc("renew_membership_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: renewMem.id, p_plan_id: planAId,
    });
    assertDomainRejection(missingKey, "renew requires idempotency key", "22023");
  });

  await runTest("12. renew_membership_v1 rollback after membership insert leaves zero orphans", async () => {
    const rbMem = mustSucceed(
      await owner1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Renew Rollback", phone: "9876500043" }).select("id").single(),
      "rbMem"
    );
    const msInit = mustSucceed(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: rbMem.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: "rb-init",
      }),
      "rb init assign"
    );
    // Pre-create a payment with key 'rb-pay-collide' owned by assignedMgr1 so renew_membership_v1
    // inserts the new membership first and THEN fails inside record_payment_v1 (23505)
    const collideKey = `rb-pay-collide-${randomUUID()}`;
    const seed = mustSucceed(
      await assignedMgr1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: rbMem.id, p_membership_id: msInit.membership_id,
        p_amount: 10, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: collideKey,
      }),
      "seed colliding payment key"
    );

    const rbFail = await staff1.client.rpc("renew_membership_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: rbMem.id, p_plan_id: planAId,
      p_discount: 0, p_amount_paid: 500, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: collideKey,
    });
    assertDomainRejection(rbFail, "payment failure after membership insert rolls back", "23505");

    assert.match(rbFail.error.message, /idempotency key conflict: unauthorized actor scope/i);
    const paymentsAfter = mustSucceed(
      await owner1.client.from("payments").select("id, membership_id, amount").eq("member_id", rbMem.id),
      "rollback payment ledger"
    );
    assert.deepEqual(paymentsAfter, [{ id: seed.payment_id, membership_id: msInit.membership_id, amount: 10 }]);

    const rowsAfter = mustSucceed(await admin.from("memberships").select("id, status").eq("member_id", rbMem.id), "read rowsAfter");
    assert.equal(rowsAfter.length, 1);
    assert.equal(rowsAfter[0].id, msInit.membership_id);
    assert.equal(rowsAfter[0].status, "active");
  });

  await runTest("13. Imported member new assignment/renewal, unknown opening balance & ₹401 overpayment rejection", async () => {
    const impRows = [{
      row_id: randomUUID(),
      full_name: "Imported Provenance Member",
      phone: "9876500040",
      joining_date: today,
      plan_id: planAId,
      start_date: "2025-01-01",
      end_date: "2025-01-31",
    }];
    const impRes = mustSucceed(
      await owner1.client.rpc("quick_import_members_v1", { p_gym_id: gym1Id, p_branch_id: branchAId, p_rows: impRows }),
      "import member with unknown balance"
    );
    assert.equal(impRes[0].status, "imported");
    const impMemberId = impRes[0].member_id;
    const histMs = mustSucceed(await admin.from("memberships").select("id, is_imported, agreed_fee, opening_paid_amount, opening_due_amount").eq("member_id", impMemberId).single(), "read histMs");
    assert.equal(histMs.is_imported, true);
    assert.equal(histMs.agreed_fee, null);
    assert.equal(histMs.opening_paid_amount, null);
    assert.equal(histMs.opening_due_amount, null);

    // Unknown historical balance stays unknown (payment allowed without catalog fallback)
    mustSucceed(
      await staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: impMemberId, p_membership_id: histMs.id,
        p_amount: 1001, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "hist-unk-pay",
      }),
      "unknown historical contract payment permitted"
    );

    // Provenance is immutable against direct update attempts
    assertDomainRejection(
      await owner1.client.from("memberships").update({ is_imported: false }).eq("id", histMs.id),
      "is_imported immutable",
      "42501"
    );

    const feeOnly = mustSucceed(await owner1.client.rpc("quick_import_members_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId,
      p_rows: [{ ...impRows[0], row_id: randomUUID(), phone: "9876500036", agreed_fee: "800" }],
    }), "fee-only history");
    assert.equal(feeOnly[0].status, "imported");
    const feeMs = mustSucceed(
      await owner1.client.from("memberships").select("id, is_imported, agreed_fee, opening_paid_amount, opening_due_amount")
        .eq("member_id", feeOnly[0].member_id).single(), "fee-only contract"
    );
    assert.equal(feeMs.is_imported, true);
    assert.equal(Number(feeMs.agreed_fee), 800);
    assert.equal(feeMs.opening_paid_amount, null);
    assert.equal(feeMs.opening_due_amount, null);
    assert.ok(mustSucceed(await staff1.client.rpc("record_payment_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: feeOnly[0].member_id,
      p_membership_id: feeMs.id, p_amount: 1001,
    }), "neither agreed fee nor catalog price establishes opening dues").payment_id);

    // Newly assigned ₹1000 membership for imported member -> pay ₹600 -> ₹400 remaining -> ₹401 rejected
    const newAssign = mustSucceed(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: impMemberId, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 600, p_payment_method: "upi", p_payment_date: today, p_idempotency_key: "imp-new-assign-600",
      }),
      "new assign for imported member"
    );
    const newAssignRow = mustSucceed(await admin.from("memberships").select("is_imported, agreed_fee").eq("id", newAssign.membership_id).single(), "read newAssignRow");
    assert.equal(newAssignRow.is_imported, false);
    assert.equal(Number(newAssignRow.agreed_fee), 1000);

    const over401 = await staff1.client.rpc("record_payment_v1", {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: impMemberId, p_membership_id: newAssign.membership_id,
      p_amount: 401, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "imp-new-over-401",
    });
    assertDomainRejection(over401, "₹401 exceeds ₹400 remaining on imported member's new contract", "22023");

    // Newly renewed membership for imported member is also non-imported (is_imported = false)
    const impRenew = mustSucceed(
      await staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: impMemberId, p_plan_id: planAId,
        p_discount: 0, p_amount_paid: 600, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "imp-new-renew",
      }),
      "new renew for imported member"
    );
    const impRenewRow = mustSucceed(await admin.from("memberships").select("is_imported, agreed_fee").eq("id", impRenew.membership_id).single(), "read impRenewRow");
    assert.equal(impRenewRow.is_imported, false);
    assert.equal(Number(impRenewRow.agreed_fee), 1000);
    assert.ok(impRenew.payment_id);
    const renewalPayment = {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: impMemberId, p_membership_id: impRenew.membership_id,
      p_amount: 401, p_payment_method: "cash", p_payment_date: today,
    };
    const overRenew = await staff1.client.rpc("record_payment_v1", renewalPayment);
    assertDomainRejection(overRenew, "renewal overpayment", "22023");
    assert.match(overRenew.error.message, /exceeds known outstanding dues/i);
    const pending = mustSucceed(await staff1.client.rpc("record_payment_v1", {
      ...renewalPayment, p_payment_status: "pending",
    }), "pending renewal overpayment");
    const approval = await assignedMgr1.client.rpc("verify_or_reject_payment_v1", {
      p_gym_id: gym1Id, p_payment_id: pending.payment_id, p_action: "approve",
    });
    assertDomainRejection(approval, "renewal over-approval", "22023");
    assert.match(approval.error.message, /exceeds known outstanding dues/i);
    mustSucceed(await staff1.client.rpc("record_payment_v1", {
      ...renewalPayment, p_amount: 400,
    }), "exact remaining renewal dues");
  });

  await runTest("14. Concurrent identical renewals, concurrent renewal + payment record & renewal + approval", async () => {
    const concMem = mustSucceed(
      await owner1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Conc Renew", phone: "9876500038" }).select("id").single(),
      "concMem"
    );
    const concInit = mustSucceed(
      await staff1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: "conc-init-ms",
      }),
      "conc init ms"
    );
    const pendClaim = mustSucceed(
      await staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id, p_membership_id: concInit.membership_id,
        p_amount: 200, p_payment_method: "upi", p_payment_status: "pending", p_payment_date: today, p_idempotency_key: "conc-pend-200",
      }),
      "seed pending claim"
    );

    // Concurrent identical renewal requests
    const [cr1, cr2] = await Promise.all([
      staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id, p_plan_id: planAId,
        p_discount: 0, p_amount_paid: 0, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "conc-renew-idem",
      }),
      staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id, p_plan_id: planAId,
        p_discount: 0, p_amount_paid: 0, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "conc-renew-idem",
      }),
    ]);
    assert.ifError(cr1.error);
    assert.ifError(cr2.error);
    assert.equal(cr1.data.membership_id, cr2.data.membership_id);
    assert.equal([cr1.data.is_duplicate, cr2.data.is_duplicate].filter(Boolean).length, 1);
    assert.ok(cr1.data.membership_id);
    assert.equal(cr1.data.success, true);
    assert.equal(cr2.data.success, true);
    const paidArgs = {
      p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id, p_plan_id: planAId,
      p_discount: 100, p_amount_paid: 500, p_payment_method: "cash", p_payment_date: null, p_idempotency_key: "conc-paid",
    };
    const paid = await Promise.all([staff1.client.rpc("renew_membership_v1", paidArgs), staff1.client.rpc("renew_membership_v1", paidArgs)]);
    const [first, retry] = paid.map((r) => mustSucceed(r, "concurrent paid renewal"));
    assert.ok(first.payment_id && first.membership_id);
    assert.equal(first.payment_id, retry.payment_id);
    assert.equal(first.payment_date, today);
    assert.equal(retry.payment_date, first.payment_date);
    assert.equal(first.membership_id, retry.membership_id);
    assert.deepEqual([first.is_duplicate, retry.is_duplicate].sort(), [false, true]);
    const receipt = mustSucceed(
      await owner1.client.from("payments").select("id, amount, payment_date, payment_status")
        .eq("membership_id", first.membership_id).single(), "one paid receipt"
    );
    assert.deepEqual(receipt, { id: first.payment_id, amount: 500, payment_date: today, payment_status: "partial" });

    // Concurrent renewal + payment recording + payment approval on same member (zero deadlocks)
    const [rNext, pRec, pApp] = await Promise.all([
      staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id, p_plan_id: planAId,
        p_discount: 0, p_amount_paid: 400, p_payment_method: "cash", p_payment_date: today, p_idempotency_key: "conc-renew-next",
      }),
      staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id, p_membership_id: concInit.membership_id,
        p_amount: 300, p_payment_method: "cash", p_payment_status: "paid", p_payment_date: today, p_idempotency_key: "conc-rec-300",
      }),
      assignedMgr1.client.rpc("verify_or_reject_payment_v1", {
        p_gym_id: gym1Id, p_payment_id: pendClaim.payment_id, p_action: "approve",
      }),
    ]);
    const next = mustSucceed(rNext, "mixed race renewal");
    assert.ok(next.membership_id && next.payment_id);
    assert.ok(mustSucceed(pRec, "mixed race recording").payment_id);
    assert.equal(mustSucceed(pApp, "mixed race verification").approved, true);
    const ledger = mustSucceed(
      await owner1.client.from("payments").select("membership_id, amount, payment_status").eq("member_id", concMem.id),
      "concurrent payments"
    );
    assert.equal(ledger.length, 4);
    assert.ok(ledger.every((row) => ["paid", "partial"].includes(row.payment_status)));
    const total = (id) => ledger.filter((row) => row.membership_id === id).reduce((sum, row) => sum + Number(row.amount), 0);
    assert.equal(total(concInit.membership_id), 500);
    assert.equal(total(first.membership_id), 500);
    assert.equal(total(next.membership_id), 400);

    // Both requests contend on the same payment key and the current membership.
    const key = "concurrent-cross-operation";
    const [renewal, recording] = await Promise.all([
      staff1.client.rpc("renew_membership_v1", { ...paidArgs, p_idempotency_key: key }),
      staff1.client.rpc("record_payment_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: concMem.id,
        p_membership_id: concInit.membership_id, p_amount: 100, p_idempotency_key: key,
      }),
    ]);
    const winner = renewal.error ? recording : renewal;
    const loser = renewal.error ? renewal : recording;
    assert.ok(mustSucceed(winner, "same-key race").payment_id);
    assertDomainRejection(loser, "same-key conflict", "23505");
    assert.match(loser.error.message, /request parameters differ from original payment/i);
    const committed = mustSucceed(
      await owner1.client.from("memberships").select("id").eq("member_id", concMem.id).eq("idempotency_key", key),
      "same-key membership count"
    );
    assert.equal(committed.length, renewal.error ? 0 : 1);
  });

  await runTest("15. renew_membership_v1 & assign_membership_v1 role, suspension & cross-branch denials", async () => {
    const authMem = mustSucceed(
      await owner1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Auth Scope", phone: "9876500042" }).select("id").single(),
      "authMem"
    );
    for (const [label, client] of [
      ["trainer", trainer1.client],
      ["suspended", suspended1.client],
      ["foreign owner2", owner2.client],
    ]) {
      assertDomainRejection(
        await client.rpc("renew_membership_v1", {
          p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: authMem.id, p_plan_id: planAId, p_idempotency_key: `deny-ren-${label}`,
        }),
        `renew denied:${label}`,
        "42501"
      );
      assertDomainRejection(
        await client.rpc("assign_membership_v1", {
          p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: authMem.id, p_plan_id: planAId, p_start_date: today, p_amount_paid: 0,
        }),
        `assign denied:${label}`,
        "42501"
      );
    }
    assertDomainRejection(
      await staff1.client.rpc("renew_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: authMem.id, p_plan_id: planBId, p_idempotency_key: "deny-ren-cross-branch",
      }),
      "renew cross-branch plan",
      "23514"
    );
  });

  await runTest("16. Bulk deterministic assignment with mixed success & failure + idempotency", async () => {
    const mBulkOk = mustSucceed(
      await owner1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchAId, full_name: "Bulk OK", phone: "9876500041" }).select("id").single(),
      "mBulkOk"
    );
    const mBulkFail = mustSucceed(
      await owner1.client.from("members").insert({ gym_id: gym1Id, branch_id: branchBId, full_name: "Bulk Foreign Branch", phone: "9876500037" }).select("id").single(),
      "mBulkFail"
    );
    const okKey = `bulk:${gym1Id}:${branchAId}:${planAId}:${today}:${mBulkOk.id}`;
    const failKey = `bulk:${gym1Id}:${branchAId}:${planAId}:${today}:${mBulkFail.id}`;

    const [bOk, bFail] = await Promise.all([
      assignedMgr1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: mBulkOk.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: okKey,
      }),
      assignedMgr1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: mBulkFail.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: failKey,
      }),
    ]);
    assert.ifError(bOk.error);
    assert.ok(bOk.data.membership_id);
    assertDomainRejection(bFail, "bulk partial branch mismatch failure", "23514");

    const bRetry = mustSucceed(
      await assignedMgr1.client.rpc("assign_membership_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_member_id: mBulkOk.id, p_plan_id: planAId,
        p_start_date: today, p_amount_paid: 0, p_idempotency_key: okKey,
      }),
      "bulk retry"
    );
    assert.equal(bOk.data.membership_id, bRetry.membership_id);
    assert.equal(bRetry.is_duplicate, true);
  });

  await runTest("17. Member portal invites & UPI claims remain blocked at database layer", async () => {
    const enrollPhone = "9876500039";
    const dummyTokenHash = createHash("sha256").update("ignored-member-token").digest("hex");
    const enrolled = mustSucceed(
      await staff1.client.rpc("quick_enroll_member_v1", {
        p_gym_id: gym1Id, p_branch_id: branchAId, p_full_name: "No Invite Member", p_phone: enrollPhone,
        p_plan_id: planAId, p_start_date: today, p_amount_paid: 0, p_token_hash: dummyTokenHash,
      }),
      "quick_enroll without member invite"
    );
    const invRows = mustSucceed(await admin.from("invitations").select("id").eq("member_id", enrolled.member_id), "read invRows");
    assert.equal(invRows.length, 0, "quick_enroll_member_v1 must not create member claim invitations");

    assertDomainRejection(
      await memberUser1.client.rpc("accept_member_claim_v2", { p_token_hash: dummyTokenHash }),
      "accept_member_claim_v2 must remain revoked",
      "42501"
    );
    assertDomainRejection(
      await memberUser1.client.from("payments").insert({
        gym_id: gym1Id, branch_id: branchAId, member_id: memberAId, amount: 100, payment_method: "upi", payment_status: "pending", payment_date: today,
      }),
      "direct member payments insert must stay denied",
      "42501"
    );
  });

  await runTest("18. Fresh verified staff invitation acceptance without pre-created profile provisions atomically", async () => {
    const freshInvitee = await createAuthedUser("invitee_fresh_noprofile", false);
    const preProfile = mustSucceed(await admin.from("profiles").select("id").eq("id", freshInvitee.userId), "pre-invite profile");
    assert.deepEqual(preProfile, [], "profile must not exist before accept_staff_invitation_v2");

    const rawStaffToken = `staff-tok-${randomUUID()}`;
    const staffTokenHash = createHash("sha256").update(rawStaffToken).digest("hex");

    mustSucceed(
      await owner1.client.from("invitations").insert({
        gym_id: gym1Id,
        type: "staff",
        role: "staff",
        email: freshInvitee.email,
        branch_ids: [branchAId],
        token_hash: staffTokenHash,
        status: "pending",
        invited_by: owner1.userId,
      }).select("id").single(),
      "create staff invite"
    );

    const wrongEmail = await owner2.client.rpc("accept_staff_invitation_v2", { p_token_hash: staffTokenHash });
    assertDomainRejection(wrongEmail, "different verified email", "42501");
    assert.match(wrongEmail.error.message, /email does not match/i);
    const invalid = await freshInvitee.client.rpc("accept_staff_invitation_v2", { p_token_hash: randomUUID() });
    assertDomainRejection(invalid, "invalid invite", "P0001");
    assert.match(invalid.error.message, /invalid or expired invitation/i);
    assert.deepEqual(mustSucceed(
      await admin.from("profiles").select("id").eq("id", freshInvitee.userId), "rejected invite profile"
    ), []);

    const accepted = mustSucceed(
      await freshInvitee.client.rpc("accept_staff_invitation_v2", { p_token_hash: staffTokenHash }),
      "accept_staff_invitation_v2 without pre-created profile"
    );
    assert.equal(accepted.success, true);
    assert.equal(accepted.gym_id, gym1Id);
    assert.equal(accepted.role, "staff");

    const postProfile = mustSucceed(await admin.from("profiles").select("id, full_name").eq("id", freshInvitee.userId).single(), "read postProfile");
    assert.equal(postProfile.id, freshInvitee.userId);
    assert.equal(postProfile.full_name, "Test invitee_fresh_noprofile");

    const guRow = mustSucceed(await admin.from("gym_users").select("id, role, status").eq("gym_id", gym1Id).eq("user_id", freshInvitee.userId).single(), "read guRow");
    assert.equal(guRow.role, "staff");
    assert.equal(guRow.status, "active");

    const ubaRows = mustSucceed(await admin.from("user_branch_access").select("branch_id").eq("gym_user_id", guRow.id), "read ubaRows");
    assert.deepEqual(ubaRows.map((r) => r.branch_id), [branchAId]);

    assertDomainRejection(
      await freshInvitee.client.rpc("accept_staff_invitation_v2", { p_token_hash: staffTokenHash }),
      "replay staff invite rejected", "P0001"
    );
  });

  console.log(`\nIntegration Summary: ${results.passed} passed, ${results.failed} failed`);
  if (results.failed > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error("Fatal harness error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    function checkCleanup(res, label) {
      if (res.error) {
        console.error(`Cleanup failed [${label}]: ${res.error.code || ""} ${res.error.message}`);
        process.exitCode = 1;
      }
    }
    for (const gId of createdGymIds) {
      checkCleanup(await admin.from("gyms").delete().eq("id", gId), `gym:${gId}`);
    }
    for (const aId of createdAccountIds) {
      checkCleanup(await admin.from("accounts").delete().eq("id", aId), `account:${aId}`);
    }
    for (const uid of createdUserIds) {
      checkCleanup(await admin.auth.admin.deleteUser(uid), `user:${uid}`);
    }
    for (const [table, ids] of [["gyms", createdGymIds], ["accounts", createdAccountIds], ["profiles", createdUserIds]]) {
      if (!ids.length) continue;
      const res = await admin.from(table).select("id").in("id", ids);
      checkCleanup(res, `verify:${table}`);
      if (res.data?.length) {
        console.error(`Cleanup warning: leftover ${table}`, res.data);
        process.exitCode = 1;
      }
    }
    for (const uid of createdUserIds) {
      const res = await admin.auth.admin.getUserById(uid);
      if (res.data?.user || (res.error && res.error.status !== 404 && res.error.code !== "user_not_found")) {
        console.error(`Cleanup verification failed for auth user ${uid}`);
        process.exitCode = 1;
      }
    }
  });
