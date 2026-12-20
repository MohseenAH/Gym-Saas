import { createClient } from "@supabase/supabase-js";
import { environment, staging } from "./environment.mjs";

export function stagingAdmin() {
  const { service } = environment();
  if (!service) throw Error("Missing staging service key");
  return createClient(staging, service, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => {
      if (new URL(input instanceof Request ? input.url : String(input)).origin !== staging)
        throw Error("Non-staging fixture request refused");
      return fetch(input, { ...init, redirect: "error" });
    } },
  });
}

// Database detail, hints and response bodies may contain row data or credentials.
class CleanupError extends Error {}
function sanitized(error, status) {
  const code = error?.code || error?.cause?.code;
  const meanings = {
    PGRST205: "table absent from schema cache", PGRST204: "column absent from schema cache",
    "42P01": "undefined table", "42703": "undefined column", "42501": "permission denied",
    "23503": "foreign key violation", "40P01": "deadlock", "57014": "statement cancelled",
    "PGRST116": "unexpected row count", user_not_found: "auth user missing",
  };
  const safeCode = /^(?:[A-Z0-9]{5}|PGRST\d{3}|[a-z_]{3,40}|E[A-Z_]{3,24})$/.test(code || "") ? code : "";
  const http = Number.isInteger(status) ? "HTTP " + status : "";
  const reason = Object.hasOwn(meanings, safeCode) ? meanings[safeCode]
    : /fetch failed|network|timeout/i.test(error?.message || "") ? "network request failed" : "request failed";
  return [http, safeCode, reason].filter(Boolean).join(" ");
}

async function request(operation, execute, allowMissing = false) {
  let result;
  try {
    result = await execute();
  } catch (error) {
    throw new CleanupError(operation + " - " + sanitized(error, error?.status));
  }
  if (allowMissing && result.error?.code === "user_not_found" && !result.data?.user) return null;
  if (result.error) throw new CleanupError(operation + " - " + sanitized(result.error, result.status ?? result.error.status));
  if (result.data == null) throw new CleanupError(operation + " - missing response data");
  return result.data;
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function scope(match) {
  if (!Object.keys(match).length || Object.values(match).some(id => !uuid.test(id)))
    throw new CleanupError("Missing or invalid fixture UUID");
  return match;
}

async function rows(db, table, match, operation = "read") {
  return request(operation + " public." + table, () => db.from(table).select("id").match(scope(match)));
}

async function absent(db, table, match) {
  const found = await rows(db, table, match, "verify empty");
  if (found.length) throw new CleanupError("verify empty public." + table + " - " + found.length + " rows remain");
}

async function remove(db, table, match) {
  // Empty result is allowed after a partial teardown. Always verify by primary key.
  await request("delete public." + table, () => db.from(table).delete().match(scope(match)).select("id"));
  await absent(db, table, { id: match.id });
}

async function identity(db, id, tag) {
  scope({ id });
  const data = await request("read auth.users", () => db.auth.admin.getUserById(id), true);
  if (!data) return null;
  if (!/^[a-f0-9]{8}-[a-f0-9]{3}$/.test(tag) || data.user?.id !== id || data.user.app_metadata?.smoke_run !== tag)
    throw new CleanupError("verify auth.users - fixture identity or smoke_run mismatch");
  return data.user;
}

async function deleteIdentity(db, id, tag) {
  if (await identity(db, id, tag)) {
    await absent(db, "accounts", { owner_id: id });
    await request("delete auth.users", () => db.auth.admin.deleteUser(id), true);
    if (await identity(db, id, tag)) throw new CleanupError("verify auth.users - user remains");
  }
  await absent(db, "profiles", { id });
}

function message(error) {
  return error instanceof CleanupError ? error.message : sanitized(error);
}

const SMOKE_DEPENDENT_TABLES = [
  "branches",
  "gym_users",
  "members",
  "memberships",
  "payments",
  "attendance",
  "expenses",
  "invitations",
];

export const SMOKE_RUN_TAG_RE = /^[a-f0-9]{8}-[a-f0-9]{3}$/;

export function validateSmokeRunTag(tag) {
  if (typeof tag !== "string" || !SMOKE_RUN_TAG_RE.test(tag)) {
    throw new CleanupError("Invalid or malformed smoke run identifier (expected <8hex>-<3hex>).");
  }
  return tag;
}

async function selectFields(db, table, match, fields = "id") {
  return request("read public." + table, () => db.from(table).select(fields).match(scope(match)));
}

async function discoverSmokeUsers(db, tag) {
  validateSmokeRunTag(tag);
  const matched = [];
  const seenPages = new Set();
  for (let page = 1; ; page++) {
    const batch = await request("list auth.users", () =>
      db.auth.admin.listUsers({ page, perPage: 100 })
    );
    const users = batch?.users || [];
    if (!users.length) break;
    const firstId = users[0]?.id;
    if (!firstId || seenPages.has(firstId)) {
      throw new CleanupError("list auth.users - repeated page during run discovery");
    }
    seenPages.add(firstId);
    for (const user of users) {
      if (user?.app_metadata?.smoke_run !== tag) continue;
      if (!uuid.test(user.id || "") || !user.email?.endsWith("-" + tag + "@gymapra-test.local")) {
        throw new CleanupError("verify auth.users - unexpected fixture identity or email for " + tag);
      }
      matched.push(user);
    }
  }
  return matched;
}

export async function recoverSmokeRun(db, tag, { apply = false } = {}) {
  validateSmokeRunTag(tag);
  const users = await discoverSmokeUsers(db, tag);
  const userIds = new Set(users.map((u) => u.id));
  for (const user of users) {
    await identity(db, user.id, tag);
  }

  const accounts = [];
  const ownerIds = new Set();
  for (const user of users) {
    const ownedAccounts = await rows(db, "accounts", { owner_id: user.id });
    for (const acc of ownedAccounts) {
      accounts.push(acc);
      ownerIds.add(user.id);
    }
  }

  const gyms = [];
  const gymIds = new Set();
  for (const acc of accounts) {
    const ownedGyms = await rows(db, "gyms", { account_id: acc.id });
    for (const gym of ownedGyms) {
      gyms.push(gym);
      gymIds.add(gym.id);
    }
  }

  // Verify no foreign staff/members live in run gyms, and no tagged users belong to foreign gyms.
  let branchCount = 0;
  let staffCount = 0;
  let memberCount = 0;
  for (const gym of gyms) {
    const branches = await rows(db, "branches", { gym_id: gym.id });
    branchCount += branches.length;
    const staff = await selectFields(db, "gym_users", { gym_id: gym.id }, "id,user_id");
    staffCount += staff.length;
    if (staff.some((s) => !userIds.has(s.user_id))) {
      throw new CleanupError("Refusing recovery: non-fixture staff found in workspace " + gym.id);
    }
    const members = await selectFields(db, "members", { gym_id: gym.id }, "id,user_id");
    memberCount += members.length;
    if (members.some((m) => m.user_id && !userIds.has(m.user_id))) {
      throw new CleanupError("Refusing recovery: non-fixture linked member in workspace " + gym.id);
    }
  }

  let profileCount = 0;
  for (const uid of userIds) {
    const staffAssignments = await selectFields(db, "gym_users", { user_id: uid }, "id,gym_id");
    if (staffAssignments.some((s) => !gymIds.has(s.gym_id))) {
      throw new CleanupError("Refusing recovery: fixture user belongs to unrelated workspace");
    }
    const memberLinks = await selectFields(db, "members", { user_id: uid }, "id,gym_id");
    if (memberLinks.some((m) => !gymIds.has(m.gym_id))) {
      throw new CleanupError("Refusing recovery: fixture member linked to unrelated workspace");
    }
    profileCount += (await rows(db, "profiles", { id: uid })).length;
  }

  // Guard against orphaned run-named gyms when Auth metadata is missing.
  const runNames = ["Smoke owner", "Smoke foreign", "Smoke Gym", "Owner Single", "Updated Single"]
    .map(prefix => `${prefix} ${tag}`);
  for (const candidateName of runNames) {
    const matchingGyms = await request("read public.gyms", () =>
      db.from("gyms").select("id,account_id").match({ name: candidateName })
    );
    for (const g of matchingGyms) {
      if (!gymIds.has(g.id)) {
        throw new CleanupError("verify public.gyms - unverified orphan workspace for " + tag);
      }
    }
  }

  const summary = {
    runTag: tag,
    applied: false,
    users: users.length,
    owners: ownerIds.size,
    accounts: accounts.length,
    gyms: gyms.length,
    branches: branchCount,
    gymUsers: staffCount,
    members: memberCount,
    profiles: profileCount,
  };

  if (!apply) {
    return summary;
  }

  if (users.length > 0 || accounts.length > 0 || gyms.length > 0) {
    await cleanupRun(db, tag, Array.from(ownerIds), Array.from(userIds));
  }

  const remainingUsers = await discoverSmokeUsers(db, tag);
  if (remainingUsers.length > 0) {
    throw new CleanupError("verify auth.users - residual fixture users remain for " + tag);
  }
  for (const uid of userIds) {
    await absent(db, "accounts", { owner_id: uid });
    await absent(db, "profiles", { id: uid });
  }
  for (const candidateName of runNames) {
    const lingering = await request("verify empty public.gyms", () =>
      db.from("gyms").select("id").match({ name: candidateName })
    );
    if (lingering.length > 0) {
      throw new CleanupError("verify empty public.gyms - residual workspace remains for " + tag);
    }
  }

  return { ...summary, applied: true, verifiedEmpty: true };
}

export async function cleanupRun(db, tag, owners, users) {
  const failures = [];
  async function attempt(id, operation) {
    try { await operation(); }
    catch (error) { failures.push(id + " " + message(error)); }
  }
  const waiting = new Set(owners);
  for (const owner of owners) {
    await attempt(owner, async () => {
      const user = await identity(db, owner, tag);
      const accounts = await rows(db, "accounts", { owner_id: owner });
      if (accounts.length && !user) throw new CleanupError("verify public.accounts - missing auth owner");
      for (const account of accounts) {
        for (const gym of await rows(db, "gyms", { account_id: account.id })) {
          const byGym = { gym_id: gym.id };
          const branches = await rows(db, "branches", byGym);
          const staff = await rows(db, "gym_users", byGym);
          await remove(db, "gyms", { id: gym.id, account_id: account.id });
          // Verification errors fail the run but must not strand the now-empty account.
          for (const table of SMOKE_DEPENDENT_TABLES)
            await attempt(gym.id, () => absent(db, table, byGym));
          for (const b of branches) await attempt(b.id, () => absent(db, "membership_plans", { branch_id: b.id }));
          for (const s of staff) await attempt(s.id, () => absent(db, "user_branch_access", { gym_user_id: s.id }));
        }
        await absent(db, "gyms", { account_id: account.id });
        await remove(db, "accounts", { id: account.id, owner_id: owner });
      }
      await absent(db, "accounts", { owner_id: owner });
      waiting.delete(owner);
    });
  }
  for (const id of users) {
    if (!waiting.has(id)) await attempt(id, () => deleteIdentity(db, id, tag));
  }
  if (failures.length) throw new CleanupError("Cleanup incomplete for " + tag + "\n" + failures.join("\n"));
}

// Recovery is intentionally narrower than normal teardown. Never delete gyms.
async function inspectOrphan(db, id, tag) {
  const user = await identity(db, id, tag);
  const accounts = await rows(db, "accounts", { owner_id: id });
  const profiles = await rows(db, "profiles", { id });
  if (!user && (accounts.length || profiles.length)) throw new CleanupError("unverified orphan without auth.users owner");
  if (user && user.email !== "owner-" + tag + "@gymapra-test.local")
    throw new CleanupError("verify auth.users - unexpected fixture email");
  if (accounts.length > 1) throw new CleanupError("verify public.accounts - ambiguous owner");
  for (const account of accounts) await absent(db, "gyms", { account_id: account.id });
  await absent(db, "gym_users", { user_id: id });
  await absent(db, "members", { user_id: id });
  return { user: !!user, account: accounts[0]?.id, profile: profiles.length > 0 };
}

export async function recoverOwners(db, roster, apply) {
  const plan = new Map();
  for (const [id, tag] of roster) {
    try { plan.set(id, await inspectOrphan(db, id, tag)); }
    catch (error) { throw new CleanupError(id + " " + message(error)); }
  }
  if (apply) {
    for (const [id, tag] of roster) {
      try {
        const current = await inspectOrphan(db, id, tag);
        const expected = plan.get(id);
        if (current.account !== expected.account || current.user !== expected.user || current.profile !== expected.profile)
          throw new CleanupError("fixture changed since preflight");
        if (current.account) await remove(db, "accounts", { id: current.account, owner_id: id });
        await deleteIdentity(db, id, tag);
        await absent(db, "accounts", { owner_id: id });
      } catch (error) { throw new CleanupError(id + " " + message(error)); }
    }
  }
  const checked = [...plan.values()];
  return { users: checked.filter(p => p.user).length, accounts: checked.filter(p => p.account).length,
    profiles: checked.filter(p => p.profile).length };
}
