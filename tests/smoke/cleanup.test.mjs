import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cleanupRun, recoverOwners, recoverSmokeRun } from "./cleanup.mjs";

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
      listUsers: ({ page = 1, perPage = 100 } = {}) => {
        const list = [...auth.values()];
        const start = (page - 1) * perPage;
        return success({ users: list.slice(start, start + perPage) });
      },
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

test("parameterized recoverSmokeRun dry-run preserves everything and --apply cleans only target run", async () => {
  const f = fixture(true);
  const unrelatedOwner = randomUUID();
  const unrelatedAccount = randomUUID();
  const unrelatedGym = randomUUID();
  f.auth.set(unrelatedOwner, {
    id: unrelatedOwner,
    app_metadata: { smoke_run: "99999999-aaa" },
    email: "owner-99999999-aaa@gymapra-test.local",
  });
  f.data.profiles.push({ id: unrelatedOwner });
  f.data.accounts.push({ id: unrelatedAccount, owner_id: unrelatedOwner });
  f.data.gyms.push({ id: unrelatedGym, account_id: unrelatedAccount, name: "Smoke owner 99999999-aaa" });
  f.data.gym_users = [
    { id: randomUUID(), gym_id: gym, user_id: id },
    { id: randomUUID(), gym_id: unrelatedGym, user_id: unrelatedOwner },
  ];

  const preview = await recoverSmokeRun(f.db, tag, { apply: false });
  assert.equal(preview.applied, false);
  assert.equal(preview.users, 1);
  assert.equal(preview.accounts, 1);
  assert.equal(preview.gyms, 1);
  assert.deepEqual(f.writes, []);

  const applied = await recoverSmokeRun(f.db, tag, { apply: true });
  assert.equal(applied.applied, true);
  assert.equal(applied.verifiedEmpty, true);
  assert.equal(f.auth.has(id), false);
  assert.equal(f.auth.has(unrelatedOwner), true);
  assert.equal(f.data.accounts.length, 1);
  assert.equal(f.data.gyms.length, 1);
  assert.equal(f.data.profiles.length, 1);

  const repeat = await recoverSmokeRun(f.db, tag, { apply: true });
  assert.equal(repeat.users, 0);
  assert.equal(repeat.verifiedEmpty, true);
});

test("recoverSmokeRun rejects invalid tags, foreign workspace links, and orphan gyms", async () => {
  for (const bad of ["", "short", "FACEFACE-ABC", "faceface-ab*", "../etc/passwd", "final-b-1234"]) {
    const f = fixture(false);
    await assert.rejects(recoverSmokeRun(f.db, bad, { apply: false }), /Invalid or malformed/);
    assert.deepEqual(f.writes, []);
  }

  const withForeignStaff = fixture(true);
  withForeignStaff.data.gym_users.push({ id: randomUUID(), gym_id: gym, user_id: randomUUID() });
  await assert.rejects(recoverSmokeRun(withForeignStaff.db, tag, { apply: true }), /non-fixture staff/);
  assert.deepEqual(withForeignStaff.writes, []);

  for (const prefix of ["Smoke owner", "Owner Single", "Updated Single"]) {
    const orphan = fixture(false);
    orphan.auth.clear();
    orphan.data.gyms.push({ id: randomUUID(), account_id: randomUUID(), name: `${prefix} ${tag}` });
    await assert.rejects(recoverSmokeRun(orphan.db, tag, { apply: true }), /unverified orphan/);
    assert.deepEqual(orphan.writes, []);
  }
});

test("parameterized recover.mjs CLI rejects malformed run tags and unapproved --apply", () => {
  const bad = spawnSync(process.execPath, ["tests/smoke/recover.mjs", "--run=bad-tag"], {
    encoding: "utf8",
    env: {},
  });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Invalid or malformed/);

  const unapproved = spawnSync(process.execPath, ["tests/smoke/recover.mjs", `--run=${tag}`, "--apply"], {
    encoding: "utf8",
    env: { GYMAPRA_SMOKE_APPROVED: "YES_STAGING_SMOKE" },
  });
  assert.equal(unapproved.status, 1);
  assert.match(unapproved.stderr, /Separate owner approval required/);
});
