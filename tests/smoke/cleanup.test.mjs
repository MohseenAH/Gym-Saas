import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cleanupRun, recoverOwners } from "./cleanup.mjs";

// In-memory adapter for cleanup only. No Supabase client or network connection.
const tag = "faceface-abc";
const id = randomUUID();
const account = randomUUID();
const gym = randomUUID();
const user = { id, app_metadata: { smoke_run: tag }, email: "owner-" + tag + "@gymapra-test.local" };
const roster = [[id, tag]];
const dependent = ["branches", "gym_users", "members", "memberships", "payments", "attendance", "expenses", "invitations"];
const success = data => ({ data, error: null });

function fixture(withGym = false) {
  const auth = new Map([[id, user]]);
  const data = {
    profiles: [{ id }], accounts: [{ id: account, owner_id: id }],
    gyms: withGym ? [{ id: gym, account_id: account }] : [],
    membership_plans: [], user_branch_access: [],
  };
  for (const table of dependent) data[table] = withGym ? [{ id: randomUUID(), gym_id: gym }] : [];
  const reads = new Set();
  const writes = [];
  const faults = new Map();
  const db = {
    auth: { admin: {
      getUserById: key => auth.has(key) ? success({ user: auth.get(key) })
        : { error: { code: "user_not_found", status: 404 }, data: { user: null } },
      deleteUser(key) {
        writes.push("auth.users");
        if (faults.has("auth.users")) return faults.get("auth.users");
        auth.delete(key);
        data.profiles = data.profiles.filter(p => p.id !== key);
        return success({ user });
      },
    } },
    from(table) {
      const matches = where => row => Object.entries(where).every(([key, value]) => row[key] === value);
      return {
        select: () => ({ match: where => {
          reads.add(table);
          if (faults.has(table)) return faults.get(table);
          if (!data[table]) return { error: { code: "PGRST205" } };
          return success(data[table].filter(matches(where)));
        } }),
        delete: () => ({ match: where => ({ select: () => {
          writes.push(table);
          const removed = data[table].filter(matches(where));
          data[table] = data[table].filter(row => !removed.includes(row));
          if (table === "gyms" && removed.length) for (const t of dependent) data[t] = [];
          return success(removed);
        } }) }),
      };
    },
  };
  return { db, data, auth, writes, reads, faults, cleanup: () => cleanupRun(db, tag, [id], [id]) };
}

test("cleanup verifies all fixture dependencies, finishes and can be repeated", async () => {
  const f = fixture(true);
  const unrelated = { id: randomUUID(), owner_id: randomUUID() };
  f.data.accounts.push(unrelated);
  await f.cleanup();
  await f.cleanup();
  assert.deepEqual(f.writes, ["gyms", "accounts", "auth.users"]);
  assert.deepEqual(f.reads, new Set(Object.keys(f.data)));
  assert.deepEqual(f.data.accounts, [unrelated]);
  assert.equal(f.auth.size, 0);
  assert.equal(f.data.profiles.length, 0);
});

test("dependent verification errors retain table and safe error codes without stranding owners", async () => {
  const f = fixture(true);
  f.faults.set("attendance", { status: 404, error: { code: "PGRST205", message: "sensitive value" } });
  f.faults.set("expenses", { status: 403, error: { code: "42501" } });
  await assert.rejects(f.cleanup(), error => {
    assert.match(error.message, /verify empty public.attendance - HTTP 404 PGRST205 table absent/);
    assert.match(error.message, /verify empty public.expenses - HTTP 403 42501 permission denied/);
    assert.doesNotMatch(error.message, /sensitive value/);
    return true;
  });
  assert.deepEqual(f.writes, ["gyms", "accounts", "auth.users"]);
});

test("failed account read retains the auth owner, then partial cleanup succeeds", async () => {
  const f = fixture();
  f.faults.set("accounts", { error: { code: "42501" } });
  await assert.rejects(f.cleanup(), /read public.accounts - 42501/);
  assert.deepEqual(f.writes, []);
  f.faults.clear();
  f.faults.set("auth.users", { error: { code: "unexpected_failure", status: 500 } });
  await assert.rejects(f.cleanup(), /delete auth.users - HTTP 500 unexpected_failure/);
  f.faults.clear();
  await f.cleanup();
  assert.deepEqual(f.writes, ["accounts", "auth.users", "auth.users"]);
  assert.equal(f.auth.size, 0);
});

test("a wrong run marker blocks workspace deletion", async () => {
  const f = fixture(true);
  f.auth.set(id, { ...user, app_metadata: {} });
  await assert.rejects(f.cleanup(), /smoke_run mismatch/);
  assert.deepEqual(f.writes, []);
});

test("recovery is read-only until apply and supports repeat after partial cleanup", async () => {
  const f = fixture();
  assert.deepEqual(await recoverOwners(f.db, roster, false), { users: 1, accounts: 1, profiles: 1 });
  assert.deepEqual(f.writes, []);
  f.data.accounts = [];
  await recoverOwners(f.db, roster, true);
  assert.deepEqual(await recoverOwners(f.db, roster, true), { users: 0, accounts: 0, profiles: 0 });
  assert.deepEqual(f.writes, ["auth.users"]);
});

test("recovery preflights every identity before deleting any accounts", async () => {
  const f = fixture();
  const other = randomUUID();
  f.auth.set(other, { ...user, id: other });
  await assert.rejects(recoverOwners(f.db, [...roster, [other, "00000000-000"]], true), /smoke_run mismatch/);
  assert.deepEqual(f.writes, []);
  await recoverOwners(f.db, roster, true);
  assert.deepEqual(f.writes, ["accounts", "auth.users"]);
});

for (const problem of ["gym", "member", "staff", "email", "multiple accounts", "missing auth"]) {
  test("recovery refuses " + problem, async () => {
    const f = fixture(problem === "gym");
    if (problem === "member") f.data.members.push({ id: randomUUID(), user_id: id });
    if (problem === "staff") f.data.gym_users.push({ id: randomUUID(), user_id: id });
    if (problem === "email") f.auth.set(id, { ...user, email: "someone@example.invalid" });
    if (problem === "multiple accounts") f.data.accounts.push({ id: randomUUID(), owner_id: id });
    if (problem === "missing auth") f.auth.clear();
    await assert.rejects(recoverOwners(f.db, roster, true), /verify empty|unexpected fixture email|ambiguous owner|unverified orphan/);
    assert.deepEqual(f.writes, []);
  });
}

test("smoke approval alone cannot enable recovery", () => {
  const result = spawnSync(process.execPath, ["tests/smoke/recover.mjs", "--apply"], {
    encoding: "utf8", env: { GYMAPRA_SMOKE_APPROVED: "YES_STAGING_SMOKE" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Separate owner approval required/);
});
