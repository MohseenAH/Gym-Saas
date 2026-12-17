import test from "node:test";
import assert from "node:assert/strict";
import { environment, staging } from "./environment.mjs";
import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";

const file = parseEnv(readFileSync(".env.staging.local","utf8"));
test("approved explicit project and matching public aliases only", () => {
  const { app, anon, service } = environment();
  assert.ok(app.NEXT_PUBLIC_SUPABASE_URL === staging && app.NEXT_PUBLIC_SUPABASE_ANON_KEY === anon &&
    app.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY === anon && !JSON.stringify(app).includes(service));
});
for (const [field, value] of Object.entries({
  TEST_SUPABASE_URL: staging + ".invalid", NEXT_PUBLIC_SUPABASE_URL: "https://other.supabase.co",
  DATABASE_URL: "postgres://invalid", DB_URL: "other", PGHOST: "other", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "wrong",
  TEST_SUPABASE_ANON_KEY: file.TEST_SUPABASE_SERVICE_ROLE_KEY,
  TEST_SUPABASE_SERVICE_ROLE_KEY: file.TEST_SUPABASE_ANON_KEY, CONFIRM_ISOLATED_TEST_PROJECT: "",
  NEXT_PUBLIC_APP_URL: "https://gymapra.com", PLAYWRIGHT_BASE_URL: "http://localhost:3001",
  NEXT_PUBLIC_SERVICE_ROLE_KEY: "forbidden",
})) {
  test("reject conflicting " + field, () => {
    assert.throws(() => environment({ [field]: value }, file));
    assert.throws(() => environment({}, { ...file, [field]: value }));
  });
}
