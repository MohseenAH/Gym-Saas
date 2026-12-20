// Explicit opt-in, real staging Auth + PostgREST. No server, browser, email or Storage objects.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { getIsolatedStagingClients } from "../helpers/supabase-test-client.ts";
import { recoverFinalB } from "./final-b-cleanup.mjs";
import { runWithCleanup } from "./sec05-storage-cleanup.mjs";

const [mode, ...extra] = process.argv.slice(2);
if (extra.length || !["--run-p1", "--after-p2a", "--after-p2b"].includes(mode)) {
  throw Error("Select --run-p1, --after-p2a or --after-p2b");
}
const { serviceClient: admin, anonClient, createAnonSessionClient } = getIsolatedStagingClients();
// Use the exact existing ownership convention so interrupted runs are recoverable.
const run = "final-b-" + randomUUID();
const users = [], gyms = [];
let phase = "setup";
const step = name => { phase = name; console.log("P1", run, name); };
async function ok(request) {
  const { data, error } = await request;
  if (error) throw error;
  assert.ok(data != null && data.success !== false);
  return data;
}
async function denied(request, code = "42501", status = 403) {
  const result = await request;
  assert.equal(result.error?.code, code);
  assert.equal(result.status, status);
  assert.equal(result.data, null);
  return result.error.message;
}
async function actor(label) {
  const email = run + "-p1-" + label + "@gymapra-test.local", password = randomUUID() + "Aa1!";
  const { user } = await ok(admin.auth.admin.createUser({
    email, password, email_confirm: true, app_metadata: { final_b_run: run, suite: "p1" },
  }));
  users.push(user.id);
  assert.equal(user.app_metadata.final_b_run, run);
  const db = createAnonSessionClient();
  const login = await ok(db.auth.signInWithPassword({ email, password }));
  assert.equal(login.user.id, user.id);
  assert.ok(login.user.email_confirmed_at && login.session.access_token);
  return { id: user.id, db };
}
const insert = (db, table, row) => ok(db.from(table).insert(row).select("id").single());
async function workspace(db) {
  const w = await ok(db.rpc("onboard_workspace_v1", {
    p_full_name: run, p_gym_name: run, p_phone: "9876500051", p_branch_name: "North", p_code: null,
  }));
  gyms.push(w.gym_id);
  assert.equal((await ok(db.rpc("workspace_entitlements_v1", { p_gym_id: w.gym_id }))).tier, "starter");
  return w;
}

async function runTests() {
  step("verified identities and positive controls");
  const owner = await actor("owner"), other = await actor("other"), member = await actor("member");
  const { gym_id, branch_id: north } = await workspace(owner.db);
  const foreign = await workspace(other.db);
  assert.notEqual(gym_id, foreign.gym_id);
  const { id: south } = await insert(owner.db, "branches", { gym_id, name: "South" });
  const { id: plan } = await insert(owner.db, "membership_plans",
    { branch_id: north, name: "P1 North", duration_days: 30, price: 1000 });
  const manager = await actor("manager"), staff = await actor("staff");
  for (const user of [member, manager, staff]) {
    await ok(admin.from("profiles").upsert({ id: user.id, full_name: run }).select("id").single());
  }
  for (const [user, role, branch_id] of [[manager, "manager", north], [staff, "staff", south]]) {
    const { id } = await insert(admin, "gym_users", { gym_id, user_id: user.id, role, status: "active" });
    await insert(admin, "user_branch_access", { gym_user_id: id, branch_id });
  }
  const { member_id, membership_id, payment_id } = await ok(manager.db.rpc("quick_enroll_member_v1", {
    p_gym_id: gym_id, p_branch_id: north, p_full_name: "P1 Member", p_phone: "9876500052",
    p_plan_id: plan, p_amount_paid: 600, p_payment_method: "cash", p_payment_idempotency_key: run + "-north",
  }));
  assert.ok(member_id && membership_id && payment_id);
  const target = { p_gym_id: gym_id, p_member_id: member_id };
  if (mode === "--after-p2a") {
    for (const [rpc, name] of [["create_owner_account", "p_name"], ["create_owner_account_v2", "p_full_name"]]) {
      await denied(owner.db.rpc(rpc, { [name]: run, p_gym_name: run, p_phone: "9876500051" }));
    }
  }
  const paymentRows = db => db.rpc("get_member_payments_for_staff_v1", target);
  const summary = db => db.rpc("get_member_servicing_summary_v1", target);
  const receipt = db => db.rpc("get_member_receipts_v1", { p_gym_id: gym_id });
  const workspaces = db => ok(db.rpc("get_member_receipt_workspaces_v1"));
  const direct = (db, table) => ok(db.from(table).select("id").eq(table === "members" ? "id" : "member_id", member_id));
  const change = (db, fields) => ok(db.from("members").update(fields).match({ gym_id, id: member_id }).select("id").single());
  await change(admin, { user_id: member.id });
  const token = (await ok(member.db.auth.getSession())).session.access_token;
  const sameSession = async () => {
    assert.ok((await ok(member.db.auth.getSession())).session.access_token === token);
    assert.equal((await ok(member.db.auth.getUser())).user.id, member.id);
  };

  step("PostgREST public and private schema boundaries");
  assert.deepEqual(await direct(manager.db, "memberships"), [{ id: membership_id }]);
  const checkIn = () => member.db.rpc("member_self_checkin_v1", target);
  const attendance = await ok(checkIn());
  assert.equal(attendance.already_checked_in, false);
  assert.deepEqual(await direct(member.db, "attendance"), [{ id: attendance.check_in_id }]);
  assert.deepEqual(await direct(member.db, "members"), [{ id: member_id }]);
  assert.deepEqual(await direct(member.db, "memberships"), [{ id: membership_id }]);
  for (const db of [anonClient, manager.db]) {
    for (const rpc of ["verify_invitation_token", "verify_invitation_token_v2"]) {
      assert.deepEqual(await ok(db.rpc(rpc, { p_token_hash: "0".repeat(64) })), {
        valid: false, error: "Invitation expired or not found",
      });
    }
    const args = { p_membership_id: membership_id };
    const helper = "_can_staff_view_membership";
    // Only this deliberately absent public signature may return PGRST202.
    const missing = await denied(db.rpc(helper, args), "PGRST202", 404);
    assert.ok(missing.includes("public." + helper) && missing.includes("p_membership_id"));
    await denied(db.schema("gymapra_p1_private").rpc(helper, args), "PGRST106", 406);
  }
  if (mode === "--after-p2b") {
    const gym = { p_gym_id: gym_id }, actor = { ...gym, p_user_id: manager.id };
    const branch = { p_branch_id: north, p_user_id: manager.id };
    for (const [name, args] of Object.entries({
      is_gym_owner: actor, is_gym_staff: actor, is_gym_owner_or_partner: gym,
      has_branch_access: branch, has_branch_read_access: branch,
      can_view_profile: { p_profile_id: manager.id },
      can_manage_gym_user: { ...gym, p_target_user_id: staff.id, p_target_role: "staff" },
      has_gym_role: { ...gym, p_roles: ["manager"], p_branch_id: north, p_allow_archived: false },
      has_follow_up_role: { ...gym, p_allowed_roles: ["manager"] },
      can_view_member_avatar_v1: { ...target, p_avatar_path: null },
    })) {
      const message = await denied(manager.db.rpc(name, args), "PGRST202", 404);
      assert.ok(message.includes("public." + name));
    }
  }

  step("transfer, payment detail isolation and servicing totals");
  await change(owner.db, { branch_id: south });
  const collect = (db, key) => db.rpc("record_payment_v1", {
    ...target, p_branch_id: south, p_membership_id: membership_id, p_amount: 100,
    p_payment_method: "upi", p_payment_status: "partial", p_notes: "South only", p_idempotency_key: run + key,
  });
  await denied(collect(manager.db, "-wrong-branch"));
  await denied(collect(other.db, "-foreign"));
  const collected = await ok(collect(staff.db, "-south"));
  assert.ok(collected.payment_id && collected.payment_id !== payment_id);
  assert.deepEqual(await direct(manager.db, "members"), []);
  assert.deepEqual(await direct(manager.db, "memberships"), [{ id: membership_id }]);
  assert.deepEqual(await direct(staff.db, "memberships"), []);
  const refs = db => db.rpc("get_historical_financial_member_refs_v1", { p_gym_id: gym_id, p_member_ids: [member_id] });
  assert.deepEqual(await ok(refs(manager.db)), [{ member_id, member_label: "P1 Member",
    reference_code: "#" + member_id.slice(0, 8).toUpperCase(), is_transferred: true }]);
  const ledger = await ok(admin.from("payments").select("id,branch_id,amount,notes").match({ gym_id, member_id, membership_id }).order("amount"));
  assert.deepEqual(ledger.map(p => [p.id, p.branch_id, p.amount]), [[collected.payment_id, south, 100], [payment_id, north, 600]]);
  assert.ok(ledger[1].notes && ledger[1].notes !== ledger[0].notes);
  assert.deepEqual(await direct(manager.db, "payments"), [{ id: payment_id }]);
  assert.deepEqual(await direct(staff.db, "payments"), []); // staff use the scoped projection
  for (const [db, row] of [[manager.db, ledger[1]], [staff.db, ledger[0]]]) {
    assert.deepEqual((await ok(paymentRows(db))).map(p => [p.id, p.notes]), [[row.id, row.notes]]);
  }
  const totals = await ok(summary(staff.db));
  assert.equal(totals.length, 1);
  const t = totals[0];
  assert.deepEqual([t.membership_id, t.branch_id, t.is_transferred_contract, t.is_balance_known,
    t.agreed_fee, t.verified_paid_total, t.remaining_due], [membership_id, north, true, true, 1000, 700, 300]);
  assert.deepEqual(Object.keys(t).sort(), [
    "agreed_fee", "branch_id", "catalog_price", "created_at", "duration_days", "end_date", "is_balance_known",
    "is_imported", "is_transferred_contract", "membership_id", "opening_due_amount", "opening_paid_amount",
    "plan_id", "plan_name", "remaining_due", "start_date", "status", "verified_paid_total",
  ]);
  await denied(summary(manager.db));

  step("active to inactive to suspended on the original session");
  const ids = ledger.map(p => p.id).sort();
  assert.deepEqual((await direct(member.db, "payments")).map(p => p.id).sort(), ids);
  assert.deepEqual(await workspaces(member.db), [{ gym_id, gym_name: run, member_status: "active" }]);
  const blockedReads = async db => {
    for (const table of ["members", "payments", "memberships", "attendance"]) assert.deepEqual(await direct(db, table), []);
  };
  const blockedMember = async () => {
    await sameSession();
    await blockedReads(member.db);
    const { data, error } = await checkIn();
    assert.ifError(error);
    assert.equal(data.success, false);
    assert.equal(data.code, "inactive");
    await denied(summary(member.db));
    await denied(paymentRows(member.db));
  };
  await change(owner.db, { status: "inactive" });
  await blockedMember();
  assert.deepEqual(await workspaces(member.db), [{ gym_id, gym_name: run, member_status: "inactive" }]);
  const receipts = await ok(receipt(member.db));
  assert.deepEqual(receipts.map(r => r.payment_id).sort(), ids);
  for (const r of receipts) {
    assert.deepEqual(Object.keys(r).sort(), ["amount", "currency", "gym_name", "membership_end_date", "membership_start_date",
      "payment_date", "payment_id", "payment_method", "payment_status", "plan_name", "receipt_number"]);
    assert.deepEqual([r.amount, r.currency, r.gym_name, r.plan_name],
      [ledger.find(p => p.id === r.payment_id).amount, "INR", run, "P1 North"]);
  }
  await change(owner.db, { status: "suspended" });
  await blockedMember();
  assert.deepEqual(await workspaces(member.db), []);
  assert.match(await denied(receipt(member.db)), /suspended/i);
  await sameSession();
  assert.deepEqual(await direct(admin, "attendance"), [{ id: attendance.check_in_id }]);

  step("independent owner authority and foreign-gym denial");
  await insert(admin, "members", { gym_id, branch_id: north, user_id: owner.id, status: "suspended", full_name: "P1 Owner", phone: "9876500053" });
  assert.match(await denied(receipt(owner.db)), /suspended/i);
  assert.deepEqual(await workspaces(owner.db), []);
  assert.deepEqual((await ok(paymentRows(owner.db))).map(p => p.id).sort(), ids);
  assert.equal((await ok(owner.db.rpc("workspace_entitlements_v1", { p_gym_id: gym_id }))).tier, "starter");
  await blockedReads(other.db);
  for (const query of [summary(other.db), paymentRows(other.db), refs(other.db), receipt(other.db),
    member.db.rpc("get_member_receipts_v1", { p_gym_id: foreign.gym_id })]) await denied(query);
}

async function cleanup() {
  console.log("P1 verifying cleanup", run);
  const result = await recoverFinalB(admin, run, { apply: true, approval: run, expectedUsers: users });
  assert.equal(result.verifiedEmpty, true);
  assert.ok(result.gyms >= gyms.length);
  for (const table of ["memberships", "payments", "attendance", "follow_up_states", "follow_up_activities"]) {
    if (gyms.length) assert.deepEqual(await ok(admin.from(table).select("gym_id").in("gym_id", gyms).limit(1)), []);
  }
  console.log("P1 cleanup verified", run);
}
const timer = setTimeout(() => { console.error("P1 timeout. Inspect run before retry", run); process.exit(1); }, 360000);
try {
  const result = await runWithCleanup({ runTests, cleanup, stopServer: async () => {} });
  for (const [stage, error] of Object.entries(result)) {
    if (!error) continue;
    const code = /^[A-Z0-9]{5,8}$/.test(error.code) ? error.code : "request/assertion";
    console.error("P1 failed", run, phase, stage, code, /hosted\.mjs:(\d+)/.exec(error.stack ?? "")?.[1]);
    process.exitCode = 1;
  }
  if (!process.exitCode) console.log("PASS P1 hosted authorization and cleanup", run);
} finally {
  clearTimeout(timer);
}
