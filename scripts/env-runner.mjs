import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { parseEnv } from "node:util";

const ROOT = process.cwd();
const STAGING_FILE = path.resolve(ROOT, ".env.staging.local");
const PROD_FILE = path.resolve(ROOT, ".env.local");

const STAGING_REF = "qlnixtidydervmkldiyw";
const STAGING_URL = `https://${STAGING_REF}.supabase.co`;
const PROD_REF = "isuuitopdcplbmsbboel";
const PROD_URL = `https://${PROD_REF}.supabase.co`;

function classifyKey(value) {
  if (!value) return "missing";
  if (value.startsWith("sb_publishable_")) return "sb_publishable_";
  if (value.startsWith("sb_secret_")) return "sb_secret_";
  if (value.startsWith("eyJ")) return "legacy_jwt";
  return "other";
}

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return null;
  return parseEnv(readFileSync(filePath, "utf8"));
}

function assertCleanProject(env, label, expectedUrl, expectedRef, forbiddenRef, requireSecret) {
  if (!env) {
    throw new Error(`Missing ${label} environment file.`);
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const pubKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secretKey = env.SUPABASE_SECRET_KEY;

  if (!url) throw new Error(`${label}: missing NEXT_PUBLIC_SUPABASE_URL.`);
  let origin;
  try {
    origin = new URL(url).origin;
  } catch {
    throw new Error(`${label}: NEXT_PUBLIC_SUPABASE_URL is malformed.`);
  }
  if (origin.includes(forbiddenRef) || origin !== expectedUrl) {
    throw new Error(
      `${label}: expected project ${expectedRef} (${expectedUrl}), got ${origin}. Aborting to prevent credential mixing.`
    );
  }
  if (!pubKey || !pubKey.startsWith("sb_publishable_")) {
    throw new Error(
      `${label}: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a valid sb_publishable_ key (got ${classifyKey(pubKey)}).`
    );
  }
  if (requireSecret && (!secretKey || !secretKey.startsWith("sb_secret_"))) {
    throw new Error(
      `${label}: SUPABASE_SECRET_KEY must be a valid sb_secret_ key (got ${classifyKey(secretKey)}).`
    );
  }
  if (secretKey && secretKey === pubKey) {
    throw new Error(`${label}: publishable and secret keys must be distinct.`);
  }
  return { url: origin, pubKey, secretKey };
}

function checkGitIgnored(relName) {
  try {
    const ignored = execFileSync("git", ["check-ignore", relName], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const tracked = execFileSync("git", ["ls-files", relName], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return { ignored: Boolean(ignored), tracked: Boolean(tracked) };
  } catch {
    return { ignored: false, tracked: false };
  }
}

async function runCheck() {
  console.log("=== GymApra Environment Check (Read-Only, Zero Secrets) ===");
  const stgEnv = loadEnvFile(STAGING_FILE);
  const prodEnv = loadEnvFile(PROD_FILE);

  const stg = assertCleanProject(stgEnv, ".env.staging.local", STAGING_URL, STAGING_REF, PROD_REF, true);
  if (stgEnv.CONFIRM_ISOLATED_TEST_PROJECT !== "YES_ISOLATED_TEST_DB") {
    throw new Error(".env.staging.local: CONFIRM_ISOLATED_TEST_PROJECT must equal YES_ISOLATED_TEST_DB.");
  }
  const prod = assertCleanProject(prodEnv, ".env.local", PROD_URL, PROD_REF, STAGING_REF, false);

  if (stg.pubKey === prod.pubKey) {
    throw new Error("CREDENTIAL MIXING DETECTED: Staging and Production share the same publishable key.");
  }

  console.log(`Staging (.env.staging.local): ${stg.url}`);
  console.log(`  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: [REDACTED ${classifyKey(stg.pubKey)} len=${stg.pubKey.length}]`);
  console.log(`  SUPABASE_SECRET_KEY: [REDACTED ${classifyKey(stg.secretKey)} len=${stg.secretKey.length}]`);
  console.log(`Production (.env.local): ${prod.url}`);
  console.log(`  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: [REDACTED ${classifyKey(prod.pubKey)} len=${prod.pubKey.length}]`);
  console.log(`  SUPABASE_SECRET_KEY: ${prod.secretKey ? `[REDACTED ${classifyKey(prod.secretKey)}]` : "not set (recommended)"}`);

  for (const name of [".env.local", ".env.staging.local"]) {
    const g = checkGitIgnored(name);
    console.log(`Git ${name}: ignored=${g.ignored} tracked=${g.tracked}`);
    if (!g.ignored || g.tracked) {
      throw new Error(`Security error: ${name} must be Git-ignored and untracked.`);
    }
  }

  // Verify live key isolation without touching database rows
  const [stgAuth, prodAuth, crossCheck, stgRest] = await Promise.all([
    fetch(`${stg.url}/auth/v1/settings`, { headers: { apikey: stg.pubKey } }),
    fetch(`${prod.url}/auth/v1/settings`, { headers: { apikey: prod.pubKey } }),
    fetch(`${prod.url}/auth/v1/settings`, { headers: { apikey: stg.pubKey } }),
    fetch(`${stg.url}/rest/v1/gyms?select=id&limit=1`, {
      headers: { apikey: stg.secretKey, Authorization: `Bearer ${stg.secretKey}` },
    }),
  ]);

  console.log(`Staging publishable key auth check: HTTP ${stgAuth.status}`);
  console.log(`Staging secret key REST read check: HTTP ${stgRest.status}`);
  console.log(`Production publishable key auth check: HTTP ${prodAuth.status}`);
  console.log(`Cross-project key rejection check: HTTP ${crossCheck.status}`);

  if (stgAuth.status !== 200 || stgRest.status !== 200 || prodAuth.status !== 200 || crossCheck.status !== 401) {
    throw new Error("Environment connectivity or isolation check failed.");
  }

  console.log("RESULT: PASS — Environments standardized, isolated, and ready.");
}

function runDev(target, extraArgs) {
  const isProd = target === "production";
  if (isProd) {
    const confirmed =
      extraArgs.includes("--confirm-production") ||
      process.env.CONFIRM_PRODUCTION === "YES_PRODUCTION_DB";
    if (!confirmed) {
      console.error("REFUSED: Starting against PRODUCTION requires explicit confirmation.");
      console.error("Use one of:");
      console.error("  npm run dev:production -- --confirm-production");
      console.error("  $env:CONFIRM_PRODUCTION='YES_PRODUCTION_DB'; npm run dev:production");
      process.exit(1);
    }
  }

  const filePath = isProd ? PROD_FILE : STAGING_FILE;
  const label = isProd ? ".env.local (PRODUCTION)" : ".env.staging.local (STAGING)";
  const loaded = loadEnvFile(filePath);
  const checked = isProd
    ? assertCleanProject(loaded, label, PROD_URL, PROD_REF, STAGING_REF, false)
    : assertCleanProject(loaded, label, STAGING_URL, STAGING_REF, PROD_REF, true);

  if (!isProd && loaded.CONFIRM_ISOLATED_TEST_PROJECT !== "YES_ISOLATED_TEST_DB") {
    throw new Error("ABORT: .env.staging.local missing CONFIRM_ISOLATED_TEST_PROJECT=YES_ISOLATED_TEST_DB.");
  }

  // Strip all inherited Supabase/app env vars before applying target env so mixing is impossible.
  const childEnv = { ...process.env };
  for (const key of Object.keys(childEnv)) {
    if (/^(NEXT_PUBLIC_SUPABASE_|SUPABASE_|TEST_SUPABASE_|CONFIRM_ISOLATED_TEST_PROJECT)/.test(key)) {
      delete childEnv[key];
    }
  }

  childEnv.NEXT_PUBLIC_SUPABASE_URL = checked.url;
  childEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = checked.pubKey;
  if (!isProd && checked.secretKey) {
    childEnv.SUPABASE_SECRET_KEY = checked.secretKey;
  }
  childEnv.NEXT_PUBLIC_APP_URL = loaded.NEXT_PUBLIC_APP_URL || "http://localhost:3001";
  childEnv.COMING_SOON_MODE = loaded.COMING_SOON_MODE || "false";

  const passArgs = extraArgs.filter((a) => a !== "--confirm-production");
  const nextBin = path.resolve(ROOT, "node_modules", "next", "dist", "bin", "next");

  console.log(`Starting GymApra dev server -> ${isProd ? "PRODUCTION" : "STAGING"} (${checked.url}) on port 3001`);
  const child = spawn(process.execPath, [nextBin, "dev", "-p", "3001", ...passArgs], {
    stdio: "inherit",
    env: childEnv,
  });
  child.on("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 0);
  });
}

const [, , mode, target = "staging", ...rest] = process.argv;

if (mode === "check") {
  runCheck().catch((err) => {
    console.error(`ENV CHECK FAILED: ${err.message}`);
    process.exit(1);
  });
} else if (mode === "dev") {
  try {
    runDev(target, rest);
  } catch (err) {
    console.error(`ENV START FAILED: ${err.message}`);
    process.exit(1);
  }
} else {
  console.error("Usage: node scripts/env-runner.mjs <check|dev> [staging|production]");
  process.exit(1);
}
