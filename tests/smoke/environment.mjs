import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

export const staging = "https://qlnixtidydervmkldiyw.supabase.co";
export const local = "http://127.0.0.1:3217";
export const runtime = ".next/smk-isolated";
export const failureLog = runtime + "/smoke-failures";
export const faultFile = runtime + "/payment-read-fault";

function requireMatch(ok, field) {
  if (!ok) throw new Error("Unsafe or incomplete smoke environment: " + field);
}

function verifyKey(key, role) {
  let payload;
  try {
    const parts = key.split(".");
    if (parts.length === 3 && parts[2]) payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  } catch { /* fail closed below */ }
  requireMatch(payload?.ref === "qlnixtidydervmkldiyw" && payload.role === role &&
    payload.exp > Date.now() / 1000, role + " staging JWT");
}

// Neither Chromium nor the Next process inherits credentials from the launching shell.
export function hostEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([name, value]) =>
    !!value && /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|COMSPEC|PATHEXT|NUMBER_OF_PROCESSORS|DISPLAY|XAUTHORITY)$/i.test(name)));
}

export function environment(vars = process.env, file = parseEnv(readFileSync(".env.staging.local", "utf8"))) {
  const url = file.TEST_SUPABASE_URL;
  const anon = file.TEST_SUPABASE_ANON_KEY;
  const service = file.TEST_SUPABASE_SERVICE_ROLE_KEY;
  requireMatch(url === staging, "TEST_SUPABASE_URL");
  requireMatch(file.CONFIRM_ISOLATED_TEST_PROJECT === "YES_ISOLATED_TEST_DB", "isolated project confirmation");
  verifyKey(anon, "anon");
  verifyKey(service, "service_role");
  const app = {
    NEXT_PUBLIC_SUPABASE_URL: staging,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anon,
    NEXT_PUBLIC_APP_URL: local,
  };
  const allowed = { ...app, TEST_SUPABASE_URL: staging, TEST_SUPABASE_ANON_KEY: anon,
    TEST_SUPABASE_SERVICE_ROLE_KEY: service, CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
    PLAYWRIGHT_BASE_URL: local };
  for (const source of [vars, file]) {
    for (const [name, value] of Object.entries(source)) {
      if (/SUPABASE|DATABASE_URL|DB_URL|DB_HOST|POSTGRES_|PGHOST|PGDATABASE|SERVICE_ROLE|(?:^|_)BASE_URL|NEXT_PUBLIC_APP_URL|NEXT_PUBLIC_SITE_URL|CONFIRM_ISOLATED_TEST_PROJECT/i.test(name)) {
        requireMatch(Object.hasOwn(allowed, name) && value === allowed[name], name);
      }
    }
  }
  requireMatch(!vars.__NEXT_PROCESSED_ENV && !vars.__NEXT_PRIVATE_STANDALONE_CONFIG, "Next overrides");
  return { app, anon, service };
}
