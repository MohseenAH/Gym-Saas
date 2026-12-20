import { test } from "node:test";
import assert from "node:assert/strict";
import { assertProtected } from "./final-b-assertions.mjs";
import { recoverFinalB } from "./final-b-cleanup.mjs";

const run = "final-b-11111111-1111-4111-8111-111111111111";
const approved = { apply: true, approval: run };
const snapshot = async () => ({ id: "protected", status: "active" });

test("requires a specific privilege failure or an empty representation and unchanged state", async () => {
  const error = { code: "42501" };
  assert.equal(await assertProtected(() => ({ error, status: 403, data: null }), snapshot), "denied");
  assert.equal(await assertProtected(() => ({ error: null, status: 200, data: [] }), snapshot), "filtered");
  for (const result of [
    { status: 200, data: [{ id: "protected" }] }, { status: 204, data: null },
    { status: 404, error: { code: "PGRST202" } }, { status: 500, error: { code: "40P01" } },
    { status: 0, error: { code: "" } }, { status: 403, error, data: [{ id: "leak" }] },
  ]) await assert.rejects(assertProtected(() => result, snapshot));
  let change = false;
  await assert.rejects(assertProtected(() => {
    change = true;
    return { status: 200, data: [] };
  }, async () => ({ change })), /Protected state changed/);
  await assert.rejects(assertProtected(() => ({}), async () => []), /Missing protected/);
});

// No transport. Exercise cleanup branching, marker discovery and the actual
// shared database teardown helper with controlled failpoints.
function fixture() {
  const user = { id: "fixture", email: run + "-owner@gymapra-test.local", app_metadata: { final_b_run: run } };
  const auth = [{ ...user, id: "other", app_metadata: {} }, user];
  const tables = {
    profiles: [{ id: user.id }],
    accounts: [{ id: "account", owner_id: user.id }],
    gyms: [{ id: "gym", name: run, account_id: "account" }],
    gym_users: [{ id: "staff", user_id: user.id, gym_id: "gym" }],
    pilot_grants: [{ recipient_id: user.id, account_id: null }],
  };
  const writes = [];
  const admin = {
    fail: "", auth: { admin: {
      listUsers: async ({ page }) => ({ data: { users: auth.slice(page - 1, page) } }),
      getUserById: async id => {
        const match = auth.find(u => u.id === id);
        return match ? { data: { user: match } } : { error: { code: "user_not_found", status: 404 } };
      },
      deleteUser: async id => {
        writes.push("Auth");
        if (admin.fail === "Auth") return { error: { message: "failed" } };
        auth.splice(auth.findIndex(u => u.id === id), 1);
        tables.pilot_grants = tables.pilot_grants.filter(g => g.recipient_id !== id);
        return { data: {} };
      },
    } },
    from(table) {
      const query = mutation => ({
        eq(key, value) { return this.in(key, [value]); },
        in(key, values) {
          const matches = r => values.includes(r[key]);
          const rows = tables[table] ?? [];
          if (!mutation) return { data: rows.filter(matches), count: rows.filter(matches).length + Number(admin.fail === "truncated") };
          writes.push(table);
          if (admin.fail === table) return { error: { message: "failed" } };
          tables[table] = rows.filter(r => !matches(r));
          return { data: null };
        },
      });
      return { select: () => query(false), delete: () => query(true) };
    },
  };
  return { admin, user, auth, tables, writes };
}

test("dry run paginates and refuses missing, wrong, or malformed approval", async () => {
  const { admin, writes } = fixture();
  assert.equal((await recoverFinalB(admin, run)).users, 1);
  await assert.rejects(recoverFinalB(admin, run, { apply: true }), /approval/);
  await assert.rejects(recoverFinalB(admin, run, { apply: true, approval: run + "x" }), /approval/);
  await assert.rejects(recoverFinalB(admin, "final-b-"), /Invalid/);
  assert.deepEqual(writes, []);
});

test("refuses cross-run relationships before the first write", async () => {
  const { admin, tables, writes } = fixture();
  tables.gyms[0].name = "not owned";
  await assert.rejects(recoverFinalB(admin, run, approved), /gym ownership/);
  tables.gyms[0].name = run;
  tables.gym_users[0].user_id = "other";
  await assert.rejects(recoverFinalB(admin, run, approved), /Non-fixture/);
  assert.deepEqual(writes, []);
});

test("refuses truncated inventories and foreign member links before cleanup", async () => {
  const { admin, tables, user, writes } = fixture();
  admin.fail = "truncated";
  await assert.rejects(recoverFinalB(admin, run, approved), /Incomplete inventory/);
  admin.fail = "";
  tables.members = [{ gym_id: "gym", user_id: "other" }];
  await assert.rejects(recoverFinalB(admin, run, approved), /Non-fixture linked member/);
  tables.members = [{ gym_id: "other", user_id: user.id }];
  await assert.rejects(recoverFinalB(admin, run, approved), /Foreign member workspace/);
  assert.deepEqual(writes, []);
});

for (const failure of ["accounts", "profiles", "Auth"]) {
  test("can recover after interrupted " + failure + " deletion", async () => {
    const { admin, auth, user, writes } = fixture();
    admin.fail = failure;
    await assert.rejects(recoverFinalB(admin, run, approved));
    assert.ok(auth.includes(user));
    if (failure !== "Auth") assert.ok(!writes.includes("Auth"));
    admin.fail = "";
    assert.equal((await recoverFinalB(admin, run, approved)).verifiedEmpty, true);
    assert.deepEqual(auth.map(u => u.id), ["other"]);
    assert.equal((await recoverFinalB(admin, run, approved)).users, 0);
  });
}

test("residual commercial records stop cleanup before Auth deletion", async () => {
  const { admin, tables, writes } = fixture();
  tables.subscription_events = [{ account_id: "account" }];
  await assert.rejects(recoverFinalB(admin, run, approved), /Residual subscription_events/);
  assert.ok(!writes.includes("Auth"));
});
