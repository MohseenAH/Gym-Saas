import { cleanupRunFixtures } from "./sec05-storage-cleanup.mjs";

const marker = /^final-b-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function requireState(condition, message) {
  if (!condition) throw new Error(message);
}

async function checked(request, operation) {
  const result = await request;
  if (!result || result.error) throw new Error(operation + " failed");
  return result.data;
}

async function discover(admin, run) {
  const users = [];
  const pages = new Set();
  for (let page = 1; ; page++) {
    const batch = await checked(admin.auth.admin.listUsers({ page, perPage: 100 }), "list Auth");
    requireState(Array.isArray(batch?.users), "Incomplete Auth inventory");
    if (!batch.users.length) break;
    const first = batch.users[0].id;
    requireState(first && !pages.has(first), "Auth enumeration repeated a page");
    pages.add(first);
    for (const user of batch.users) {
      if (user.app_metadata?.final_b_run !== run) continue;
      requireState(user.id && user.email?.startsWith(run + "-") &&
        user.email.endsWith("@gymapra-test.local"), "Unverified Auth ownership");
      users.push(user);
    }
  }
  return users;
}

// Both automated teardown and recovery rediscover committed fixtures even after
// a lost createUser response. Never use an email prefix as deletion authority.
/** @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {string} run
 * @param {{apply?: boolean, approval?: string, expectedUsers?: string[]}} [options]
 */
export async function recoverFinalB(admin, run, { apply = false, approval = "", expectedUsers = [] } = {}) {
  requireState(marker.test(run), "Invalid FINAL-B marker");
  requireState(!apply || approval === run, "Cleanup requires approval for this exact run");
  const found = await discover(admin, run);
  const users = found.map(u => u.id);
  requireState(expectedUsers.every(id => users.includes(id)), "Auth ownership incomplete");
  async function verifyUser(id) {
    const { user } = await checked(admin.auth.admin.getUserById(id), "verify Auth");
    requireState(user?.id === id && user.app_metadata?.final_b_run === run &&
      user.email === found.find(u => u.id === id)?.email, "Auth marker changed");
  }
  for (const id of users) await verifyUser(id);

  async function list(table, key, ids, fields = key) {
    if (!ids.length) return [];
    const result = await admin.from(table).select(fields, { count: "exact" }).in(key, ids);
    const values = await checked(result, "read " + table);
    requireState(Array.isArray(values) && result.count === values.length, "Incomplete inventory for " + table);
    return values;
  }
  const accounts = await list("accounts", "owner_id", users, "id,owner_id");
  const accountIds = accounts.map(a => a.id);
  const gyms = await list("gyms", "account_id", accountIds, "id,name,account_id");
  const gymIds = gyms.map(g => g.id);
  const byName = await list("gyms", "name", [run], "id");
  requireState(gyms.every(g => g.name === run) && byName.every(g => gymIds.includes(g.id)),
    "Unverified gym ownership");
  const staff = await list("gym_users", "gym_id", gymIds, "id,user_id");
  requireState(staff.every(u => users.includes(u.user_id)), "Non-fixture staff in workspace");
  const assignments = await list("gym_users", "user_id", users, "gym_id");
  requireState(assignments.every(u => gymIds.includes(u.gym_id)), "Foreign workspace assignment");
  const members = await list("members", "gym_id", gymIds, "user_id");
  requireState(members.every(m => m.user_id == null || users.includes(m.user_id)), "Non-fixture linked member");
  const links = await list("members", "user_id", users, "gym_id");
  requireState(links.every(m => gymIds.includes(m.gym_id)), "Foreign member workspace");
  const branches = await list("branches", "gym_id", gymIds, "id");
  const grants = await list("pilot_grants", "recipient_id", users, "account_id");
  requireState(grants.every(g => !g.account_id || accountIds.includes(g.account_id)), "Foreign pilot grant");
  const summary = { users: users.length, accounts: accounts.length, gyms: gyms.length,
    staff: staff.length, branches: branches.length, grants: grants.length };
  if (!apply) return summary;

  // Do not pass Auth IDs to the shared helper. It accumulates errors and
  // otherwise continues into Auth deletion even when a database step fails.
  await cleanupRunFixtures({ admin, gymIds, accountIds, userIds: [], verifyRows: true, verifyStorage: false });
  const checks = [
    ["accounts", "owner_id", users], ["gyms", "account_id", accountIds],
    ["subscription_events", "account_id", accountIds], ["account_limits", "account_id", accountIds],
    ["pilot_grants", "account_id", accountIds], ["invitations", "gym_id", gymIds],
    ["gym_users", "gym_id", gymIds], ["branches", "gym_id", gymIds], ["members", "gym_id", gymIds],
    ...["memberships","payments","attendance","follow_up_states","follow_up_activities"].map(table => [table,"gym_id",gymIds]),
    ["user_branch_access", "gym_user_id", staff.map(u => u.id)],
    ["membership_plans", "branch_id", branches.map(b => b.id)],
  ];
  async function empty([table, key, ids]) {
    requireState((await list(table, key, ids)).length === 0, "Residual " + table);
  }
  for (const check of checks) await empty(check);
  for (const id of users) {
    await verifyUser(id);
    await checked(admin.from("profiles").delete().eq("id", id), "delete profile");
  }
  await empty(["profiles", "id", users]);
  for (const id of users) {
    await verifyUser(id);
    await checked(admin.auth.admin.deleteUser(id), "delete Auth");
    const { error } = await admin.auth.admin.getUserById(id);
    requireState(error?.status === 404 && error.code === "user_not_found", "Auth cleanup unconfirmed");
  }
  // Unredeemed grants reference Auth and disappear only after Auth deletion.
  await empty(["pilot_grants", "recipient_id", users]);
  requireState((await discover(admin, run)).length === 0, "Residual Auth users");
  await empty(["gyms", "name", [run]]);
  return { ...summary, verifiedEmpty: true };
}
