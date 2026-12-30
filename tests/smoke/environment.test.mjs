import test from "node:test";
import assert from "node:assert/strict";
import { environment, staging } from "./environment.mjs";
import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const file = parseEnv(readFileSync(".env.staging.local","utf8"));
test("expense transport failures identify the stage without exposing request details", async () => {
  const flags = [];
  const client = { fetch: async () => {
    throw new Error("sensitive detail", { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
  } };
  runInNewContext(readFileSync("tests/smoke/network.cjs", "utf8"), {
    global: client, URL, require: () => ({ appendFileSync: (_, message) => flags.push(message) }),
    process: { env: { SMOKE_LOCAL: "http://127.0.0.1:3217", SMOKE_BACKEND: staging } },
  });
  await assert.rejects(client.fetch(staging + "/rest/v1/rpc/create_expense_v1", { method: "POST" }));
  await assert.rejects(client.fetch(staging + "/rest/v1/expenses?gym_id=eq.private"));
  assert.deepEqual(flags, [
    "server fetch failed expense-create UND_ERR_CONNECT_TIMEOUT\n",
    "server fetch failed expense-read UND_ERR_CONNECT_TIMEOUT\n",
  ]);
});
test("smoke bounds requests, surfaces failures and never retries mutations", async () => {
  const calls = [], flags = [];
  const client = { fetch: (url, options) => new Promise((resolve, reject) =>
    calls.push({ url, options, resolve, reject })) };
  runInNewContext(readFileSync("tests/smoke/network.cjs", "utf8"), {
    global: client, URL, require: () => ({ appendFileSync: (_, message) => flags.push(message) }),
    process: { env: { SMOKE_LOCAL: "http://127.0.0.1:3217", SMOKE_BACKEND: staging, GYMAPRA_SMOKE_POOL: "1" } },
  });
  const read = client.fetch(staging + "/rest/v1/members");
  const write = client.fetch(staging + "/rest/v1/members", { method: "POST" });
  const rpc = client.fetch(staging + "/rest/v1/rpc/example");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, "POST");
  calls[1].reject(new Error("sensitive detail"));
  await assert.rejects(write, /sensitive detail/);
  assert.deepEqual(flags, ["server fetch failed data Error\n"]);
  assert.equal(calls.length, 3);
  assert.ok(calls[2].url.endsWith("/rpc/example"));
  for (const call of [calls[0], calls[2]]) {
    assert.equal(call.options.redirect, "error");
    call.resolve({ ok: true });
  }
  await Promise.all([read, rpc]);
  await assert.rejects(client.fetch("https://other.invalid"), /refused/);
  assert.equal(calls.length, 3);
});
test("approved explicit project and matching public aliases only", () => {
  const { app, anon, service } = environment();
  assert.ok(app.NEXT_PUBLIC_SUPABASE_URL === staging && app.NEXT_PUBLIC_SUPABASE_ANON_KEY === anon &&
    app.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY === anon && !JSON.stringify(app).includes(service));
});
for (const [field, value] of Object.entries({
  TEST_SUPABASE_URL: staging + ".invalid", NEXT_PUBLIC_SUPABASE_URL: "https://other.supabase.co",
  DATABASE_URL: "postgres://invalid", DB_URL: "other", PGHOST: "other", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "wrong",
  TEST_SUPABASE_ANON_KEY: file.SUPABASE_SECRET_KEY ?? file.TEST_SUPABASE_SERVICE_ROLE_KEY,
  TEST_SUPABASE_SERVICE_ROLE_KEY: file.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? file.TEST_SUPABASE_ANON_KEY, CONFIRM_ISOLATED_TEST_PROJECT: "",
  NEXT_PUBLIC_APP_URL: "https://gymapra.com", PLAYWRIGHT_BASE_URL: "http://localhost:3001",
  NEXT_PUBLIC_SERVICE_ROLE_KEY: "forbidden",
})) {
  test("reject conflicting " + field, () => {
    assert.throws(() => environment({ [field]: value }, file));
    assert.throws(() => environment({}, { ...file, [field]: value }));
  });
}
