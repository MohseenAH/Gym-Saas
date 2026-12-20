// Direct PostgREST integration. No Next build, dotenv fallback, customer mail or payment calls.
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { assertProtected } from "./final-b-assertions.mjs";
import { recoverFinalB } from "./final-b-cleanup.mjs";
import { runWithCleanup, verifyStagingEnvironment } from "./sec05-storage-cleanup.mjs";

if (process.env.GYMAPRA_FINAL_B_APPROVED !== "YES_FINAL_B_STAGING") {
  throw new Error("FINAL-B requires explicit staging approval");
}
const { supabaseUrl, anonKey, serviceKey } = verifyStagingEnvironment();
const run = "final-b-" + randomUUID();
const users = [];
let phase = "preflight";
let failure = false;
const hash = value => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("hex").toUpperCase();
const future = days => new Date(Date.now() + days * 86400000).toISOString();
const client = key => createClient(supabaseUrl, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch(input, init) {
    const target = new URL(input instanceof Request ? input.url : String(input));
    if (target.origin !== supabaseUrl) throw Error("Unexpected origin");
    const timeout = AbortSignal.timeout(15000);
    return fetch(input, { ...init, redirect: "error",
      signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  } },
});
const admin = client(serviceKey);
async function ok(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
async function denied(query, code = "42501", message) {
  const { error } = await query;
  assert.equal(error?.code, code);
  if (message) assert.match(error.message, message);
}
async function actor(label) {
  const email = run + "-" + label + "@gymapra-test.local";
  const password = secret();
  const { user } = await ok(admin.auth.admin.createUser({
    email, password, email_confirm: true, app_metadata: { final_b_run: run },
  }));
  assert.equal(user.app_metadata.final_b_run, run);
  users.push(user.id);
  const db = client(anonKey);
  const login = await ok(db.auth.signInWithPassword({ email, password }));
  assert.equal(login.user.id, user.id);
  return { db, id: user.id, email };
}
const row = (table, match) => ok(admin.from(table).select("*").match(match).single());
const rows = (table, match) => ok(admin.from(table).select("*").match(match));
const start = name => { phase = name; console.log(run, name); };
const onboard = (db, code = null) => db.rpc("onboard_workspace_v1", {
  p_full_name: run, p_gym_name: run, p_branch_name: "Central", p_phone: "+919800011122", p_code: code,
});
async function runTests() {
  start("1 identity and onboarding");
  // Check proposal availability before creating users.
  const plans = await ok(admin.from("plan_limits").select("tier,branches,members,staff"));
  assert.deepEqual(plans.map(plan => plan.tier).sort(), ["enterprise", "pro", "starter"]);
  for (const plan of plans) assert.deepEqual([plan.branches, plan.members, plan.staff], [null, null, null]);
  const owner = await actor("owner");
  const other = await actor("other");
  const staff = await actor("staff");
  const partner = await actor("partner");
  const db = owner.db;
  await denied(onboard(db, secret()), "22023");
  assert.equal((await rows("accounts", { owner_id: owner.id })).length, 0);
  const created = await Promise.all([onboard(db), onboard(db)]);
  const first = await ok(created[0]);
  assert.deepEqual(await ok(created[1]), first);
  const { account_id, gym_id, branch_id } = first;
  const foreign = await ok(onboard(other.db));
  const account = await row("accounts", { owner_id: owner.id });
  assert.equal(account.id, account_id);
  assert.equal((await row("gyms", { account_id })).id, gym_id);
  assert.equal((await row("branches", { gym_id })).name, "Central");
  assert.equal(Date.parse(account.trial_ends_at) - Date.parse(account.created_at), 14 * 86400000);
  const term = who => who.rpc("workspace_entitlements_v1", { p_gym_id: gym_id });
  const initial = await ok(term(db));
  assert.equal(initial.tier, "starter");
  assert.equal(initial.kind, "trial");
  assert.equal(initial.is_active, true);
  await denied(term(other.db));
  const accountState = () => row("accounts", { id: account_id });
  await assertProtected(() => db.from("accounts").update({ subscription_tier: "pro", trial_ends_at: future(200) })
    .eq("id", account_id).select("id"), accountState);

  start("2 invitation rotation, confirmed recipients and staff scope");
  const invite = async (person, role, inviter = owner) => {
    const token = hash(secret());
    const { id } = await ok(inviter.db.from("invitations").insert({
      gym_id, email: person.email, type: "staff", role, branch_ids: [branch_id],
      invited_by: inviter.id, status: "pending", token_hash: token,
    }).select("id").single());
    return { id, token };
  };
  const accept = (person, token) => person.db.rpc("accept_staff_invitation_v2", { p_token_hash: token });
  const partnerLink = await invite(partner, "partner");
  await ok(accept(partner, partnerLink.token));
  const links = await Promise.allSettled([invite(staff, "staff"), invite(staff, "staff", partner)]);
  assert.equal(links.filter(r => r.status === "fulfilled").length, 1);
  const duplicate = links.find(r => r.status === "rejected").reason;
  assert.equal(duplicate.code, "23505");
  assert.match(duplicate.message, /Pending invitation already exists/);
  const link = links.find(r => r.status === "fulfilled").value;
  const rotate = (who, token) => who.rpc("rotate_staff_invitation_v1", {
    p_gym_id: gym_id, p_invitation_id: link.id, p_token_hash: token,
  });
  const old = () => row("invitations", { id: link.id });
  const original = await old();
  await denied(rotate(other.db, hash(secret())));
  assert.deepEqual(await old(), original);
  // Unique conflict after revocation must roll the entire transaction back.
  await denied(rotate(db, partnerLink.token), "23505");
  assert.deepEqual(await old(), original);
  const hashes = [hash(secret()), hash(secret())];
  const rotated = await Promise.all(hashes.map(h => rotate(db, h)));
  const winner = rotated.findIndex(r => r.data?.invitation_id);
  assert.ok(winner >= 0);
  await denied(rotated[1 - winner], "42501", /Invitation unavailable/);
  const token = hashes[winner];
  const replacement = await ok(rotated[winner]);
  assert.equal(replacement.replaced_id, link.id);
  assert.notEqual(replacement.invitation_id, link.id);
  const oldRow = await old();
  assert.equal(oldRow.status, "revoked");
  assert.equal(oldRow.token_hash, original.token_hash);
  assert.equal(oldRow.invited_by, original.invited_by);
  const current = () => row("invitations", { id: replacement.invitation_id });
  const pending = await current();
  assert.equal(pending.status, "pending");
  assert.equal(pending.email, staff.email);
  assert.equal(pending.role, "staff");
  assert.deepEqual(pending.branch_ids, [branch_id]);
  assert.equal(pending.token_hash, token);
  await denied(accept(staff, link.token), "P0001", /Invalid or expired invitation/);
  await denied(accept(other, token), "42501", /email does not match/);
  assert.deepEqual(await current(), pending);
  assert.deepEqual(await rows("gym_users", { gym_id, user_id: other.id }), []);
  const accepts = await Promise.all([accept(staff, token), staff.db.rpc("accept_invitation", { p_token_hash: token })]);
  assert.equal(accepts.filter(r => r.data?.success === true).length, 1);
  await denied(accepts.find(r => r.error), "P0001", /Invalid or expired invitation/);
  assert.equal((await current()).status, "accepted");
  const target = await row("gym_users", { gym_id, user_id: staff.id });
  const edit = (who, role, ids) => who.rpc("update_staff_access_v1", {
    p_gym_id: gym_id, p_gym_user_id: target.id, p_role: role, p_branch_ids: ids,
  });
  const staffState = () => row("gym_users", { id: target.id });
  const scopeState = () => row("user_branch_access", { gym_user_id: target.id });
  const initialScope = await scopeState();
  assert.equal(initialScope.branch_id, branch_id);
  await denied(edit(staff.db, "manager", [branch_id]));
  await denied(edit(other.db, "manager", [branch_id]));
  await denied(edit(db, "owner", []));
  await denied(edit(partner.db, "partner", []));
  await denied(edit(db, "manager", [foreign.branch_id]), "22023");
  assert.equal((await row("gym_users", { id: target.id })).role, "staff");
  assert.deepEqual(await staffState(), target);
  assert.deepEqual(await scopeState(), initialScope);
  await assertProtected(() => db.from("gym_users").update({ role: "partner" })
    .eq("id", target.id).select("id"), staffState);
  await assertProtected(() => db.from("user_branch_access").delete()
    .eq("gym_user_id", target.id).select("gym_user_id"), scopeState);

  start("3 isolated branch, member and staff capacity");
  await ok(admin.from("account_limits").insert({ account_id, branches: 2, members: 1, staff: 1 }));
  await assertProtected(() => db.from("account_limits").update({ branches: 10 })
    .eq("account_id", account_id).select("account_id"), () => row("account_limits", { account_id }));
  const branches = await Promise.all(["East","West"].map(name =>
    db.from("branches").insert({ gym_id, name, is_active: true }).select("id").single()));
  assert.equal(branches.filter(r => r.data?.id).length, 1);
  await denied(branches.find(r => r.error), "23514", /limit reached for branches/);
  assert.equal((await rows("branches", { gym_id })).length, 2);
  const next = branches.find(r => r.data).data.id;
  assert.equal(await ok(edit(db, "manager", [next])), true);
  assert.equal((await row("user_branch_access", { gym_user_id: target.id })).branch_id, next);
  assert.equal((await row("gym_users", { id: target.id })).role, "manager");
  const access = await ok(staff.db.from("branches").select("id").eq("gym_id", gym_id));
  assert.deepEqual(access, [{ id: next }]);
  // Each temporary override is scoped to this one fixture account.
  const limits = async patch => {
    const saved = await ok(admin.from("account_limits").update(patch).eq("account_id", account_id).select().single());
    for (const [key, value] of Object.entries(patch)) assert.equal(saved[key], value);
  };
  await limits({ branches: 3 });
  const second = await ok(admin.from("gyms").insert({ account_id, name: run }).select("id").single());
  const west = await ok(admin.from("branches").insert({ gym_id: second.id, name: "West" }).select("id").single());
  const member = (n, gym, branch) => db.from("members").insert({ gym_id: gym, branch_id: branch,
    full_name: run+n, phone: "+91980001112"+n, status: "active" }).select("id").single();
  const members = () => ok(admin.from("members").select("id").in("gym_id", [gym_id, second.id]));
  const creations = await Promise.all([member(1, gym_id, branch_id), member(2, second.id, west.id)]);
  assert.equal(creations.filter(r => r.data?.id).length, 1);
  await denied(creations.find(r => r.error), "23514", /limit reached for members/);
  assert.equal((await members()).length, 1);
  await limits({ members: 2 });
  await ok(db.from("membership_plans").insert({ branch_id, name: "Import", duration_days: 30, price: 1000 }));
  const batch = [3,4].map(i => ({ row_id: randomUUID(), full_name: run+i, phone: "988888888"+i }));
  const bulk = () => ok(db.rpc("quick_import_members_v1", { p_gym_id: gym_id, p_branch_id: branch_id, p_rows: batch }));
  const imported = await bulk();
  assert.deepEqual(imported.map(r => r.status), ["imported", "failed"]);
  assert.equal(imported[1].code, "23514");
  const retry = await bulk();
  assert.deepEqual(retry.map(r => r.status), ["already_imported", "failed"]);
  assert.equal(retry[0].member_id, imported[0].member_id);
  assert.equal(retry[1].code, "23514");
  const retained = (await members()).map(m => m.id).sort();
  assert.equal(retained.length, 2);
  await limits({ members: 1 });
  await denied(member(5, gym_id, branch_id), "23514", /limit reached for members/);
  assert.deepEqual((await members()).map(m => m.id).sort(), retained);
  const stale = await invite(staff, "staff");
  const status = value => db.from("gym_users").update({ status: value }).eq("id", target.id).select("status").single();
  assert.equal((await ok(status("suspended"))).status, "suspended");
  assert.equal((await row("invitations", { id: stale.id })).status, "revoked");
  await denied(accept(staff, stale.token), "P0001", /Invalid or expired invitation/);
  assert.deepEqual(await ok(staff.db.from("branches").select("id").eq("gym_id", gym_id)), []);
  await denied(status("active"), "23514", /limit reached for staff/);
  assert.equal((await row("gym_users", { id: target.id })).status, "suspended");
  await limits({ staff: 2 });
  assert.equal((await ok(status("active"))).status, "active");

  await limits({ staff: 3 });
  const contenders = [await actor("slot1"), await actor("slot2")];
  const invitations = await Promise.all(contenders.map(person => invite(person, "trainer")));
  const responses = await Promise.all(contenders.map((person, i) => accept(person, invitations[i].token)));
  assert.equal(responses.filter(r => r.data?.success === true).length, 1);
  const lost = responses.findIndex(r => r.error);
  await denied(responses[lost], "23514", /limit reached for staff/);
  assert.equal((await row("invitations", { id: invitations[lost].id })).status, "pending");
  assert.deepEqual(await rows("gym_users", { gym_id, user_id: contenders[lost].id }), []);
  assert.equal((await rows("gym_users", { gym_id, status: "active" })).length, 4);

  start("4 pilot eligibility, contention and replay");
  const code = secret();
  const grant = (who, value, days) => admin.from("pilot_grants").insert({
    code_hash: hash(value), recipient_id: who.id, duration_days: 60, valid_until: future(days),
  });
  await ok(grant(owner, code, 1));
  const expired = secret();
  await ok(grant(owner, expired, -1));
  const redeem = (who, value, gym = gym_id) => who.rpc("redeem_pilot_code_v1", { p_gym_id: gym, p_code: value });
  for (const person of [staff, partner, other]) await denied(redeem(person.db, code));
  await denied(redeem(other.db, code, foreign.gym_id), "22023");
  await denied(redeem(db, expired), "22023");
  await denied(redeem(db, secret()), "22023");
  await assertProtected(() => db.from("pilot_grants").select("code_hash").eq("recipient_id", owner.id),
    () => row("pilot_grants", { code_hash: hash(code) }));
  assert.deepEqual(await accountState(), account);
  assert.deepEqual(await rows("subscription_events", { account_id }), []);
  assert.equal((await row("pilot_grants", { recipient_id: owner.id, code_hash: hash(code) })).redeemed_at, null);
  const race = await Promise.all([redeem(db, code), redeem(db, code)]);
  assert.equal(race.filter(r => r.data?.success === true).length, 1);
  await denied(race.find(r => r.error), "22023", /already redeemed/);
  await denied(redeem(db, code), "22023", /already redeemed/);
  const pilot = await ok(term(db));
  assert.equal(pilot.kind, "pilot");
  assert.equal(pilot.tier, "pro");
  assert.equal((await row("subscription_events", { account_id })).operation, "pilot");
  assert.equal((await row("pilot_grants", { account_id })).recipient_id, owner.id);

  start("5 privileged activation, extension and retry safety");
  const args = { p_account_id: account_id, p_request_id: randomUUID(), p_operation: "activate",
    p_tier: "pro", p_ends_at: future(90), p_operator_id: randomUUID() };
  const manage = (who, overrides = {}) => who.rpc("manage_subscription_v1", { ...args, ...overrides });
  const pilotAccount = await accountState();
  for (const who of [db, partner.db, other.db]) {
    await denied(manage(who));
    assert.deepEqual(await accountState(), pilotAccount);
    assert.equal((await rows("subscription_events", { account_id })).length, 1);
  }
  const results = await Promise.all([manage(admin), manage(admin)]);
  for (const result of results) assert.equal((await ok(result)).kind, "paid");
  await denied(manage(admin, { p_tier: "starter" }), "22023");
  await denied(manage(admin, { p_request_id: randomUUID(), p_operation: "extend", p_ends_at: future(70) }), "22023");
  const end = future(120);
  await ok(manage(admin, { p_request_id: randomUUID(), p_operation: "extend", p_ends_at: end }));
  assert.equal(Date.parse((await ok(term(db))).ends_at), Date.parse(end));
  assert.equal((await rows("subscription_events", { account_id })).length, 3);
  await denied(redeem(db, code), "22023");
  const removed = await ok(db.from("gym_users").delete().eq("id", target.id).select("id").single());
  assert.equal(removed.id, target.id);
  assert.deepEqual(await rows("user_branch_access", { gym_user_id: target.id }), []);
  assert.deepEqual(await ok(staff.db.from("branches").select("id").eq("gym_id", gym_id)), []);
  assert.equal((await row("accounts", { id: foreign.account_id })).subscription_tier, "starter");
  assert.deepEqual((await members()).map(m => m.id).sort(), retained);
}

async function cleanup() {
  console.log(run, "verifying fixture ownership and cleanup");
  const summary = await recoverFinalB(admin, run, { apply: true, approval: run, expectedUsers: users });
  assert.equal(summary.verifiedEmpty, true);
  console.log(run, "cleanup verified");
}
const watchdog = setTimeout(() => {
  console.error(run, "timeout, inspect run-specific fixtures before retry");
  process.exit(1);
}, 360000);
try {
  const result = await runWithCleanup({ runTests, cleanup, stopServer: async () => {} });
  for (const [label, error] of Object.entries(result)) {
    if (!error) continue;
    failure = true;
    const category = /^[0-9A-Z]{5}$/.test(error.code) ? error.code : "request or assertion";
    const line = /final-b-staging[.]mjs:(\d+)/.exec(error.stack ?? "")?.[1] ?? "unknown";
    console.error(run, phase, label, category, "line", line);
  }
  if (!failure) console.log(run, "5 phases passed");
} finally {
  clearTimeout(watchdog);
}
process.exitCode = failure ? 1 : 0;
