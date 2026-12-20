import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

export const APPROVED_STAGING_REF = "qlnixtidydervmkldiyw";
export const APPROVED_STAGING_ORIGIN = "https://qlnixtidydervmkldiyw.supabase.co";
export const FORBIDDEN_PROD_REF = "isuuitopdcplbmsbboel";
export const SMOKE_LOCAL_ORIGIN = "http://127.0.0.1:3217";
export const E2E_LOCAL_ORIGIN = "http://127.0.0.1:3218";

const CONFLICTING_ENV_RE =
  /SUPABASE|DATABASE_URL|DB_URL|DB_HOST|POSTGRES_|PGHOST|PGDATABASE|SERVICE_ROLE|(?:^|_)BASE_URL|NEXT_PUBLIC_APP_URL|NEXT_PUBLIC_SITE_URL|CONFIRM_ISOLATED_TEST_PROJECT/i;

const HOST_ENV_ALLOWLIST_RE =
  /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|COMSPEC|PATHEXT|NUMBER_OF_PROCESSORS|DISPLAY|XAUTHORITY)$/i;

/**
 * Returns a sanitized host environment without credentials or dotenv variables.
 * @param {Record<string, string | undefined>} [vars]
 * @returns {Record<string, string>}
 */
export function buildSafeHostEnvironment(vars = process.env) {
  return Object.fromEntries(
    Object.entries(vars).filter(([name, value]) => Boolean(value) && HOST_ENV_ALLOWLIST_RE.test(name))
  );
}

/**
 * Reads an explicit staging dotenv file if present. Never reads `.env.local` or `.env`.
 * @param {string} [filePath]
 * @returns {Record<string, string | undefined> | null}
 */
export function loadStagingEnvFile(filePath = path.resolve(process.cwd(), ".env.staging.local")) {
  if (!existsSync(filePath)) return null;
  return parseEnv(readFileSync(filePath, "utf8"));
}

/**
 * Decodes and validates an HS256/RS256-shaped Supabase JWT for the approved staging ref.
 * @param {string | undefined} token
 * @param {"anon" | "service_role"} expectedRole
 * @param {number} [nowSec]
 */
export function verifyStagingJwt(token, expectedRole, nowSec = Date.now() / 1000) {
  let payload = null;
  if (typeof token === "string") {
    const parts = token.split(".");
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
      try {
        payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      } catch {
        payload = null;
      }
    }
  }
  if (
    !payload ||
    payload.ref !== APPROVED_STAGING_REF ||
    payload.role !== expectedRole ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= nowSec
  ) {
    throw new Error(
      `Aborted: ${expectedRole} JWT does not match active staging project (${APPROVED_STAGING_REF}).`
    );
  }
  return payload;
}

/**
 * Fails closed unless explicit staging project config, matching JWTs, clean env boundaries,
 * and optional per-suite approval are verified. Never falls back to `.env.local`.
 * @param {{
 *   vars?: Record<string, string | undefined>;
 *   stagingFile?: Record<string, string | undefined> | null;
 *   localOrigin?: string;
 *   requireServiceKey?: boolean;
 *   approvalEnv?: string;
 *   expectedApproval?: string;
 *   allowedApprovalValues?: string[];
 * }} [options]
 */
export function assertStagingEnvironment({
  vars = process.env,
  stagingFile = loadStagingEnvFile(),
  localOrigin,
  requireServiceKey = true,
  approvalEnv,
  expectedApproval,
  allowedApprovalValues,
} = {}) {
  const url = vars.TEST_SUPABASE_URL ?? stagingFile?.TEST_SUPABASE_URL;
  const anonKey = vars.TEST_SUPABASE_ANON_KEY ?? stagingFile?.TEST_SUPABASE_ANON_KEY;
  const serviceKey =
    vars.TEST_SUPABASE_SERVICE_ROLE_KEY ?? stagingFile?.TEST_SUPABASE_SERVICE_ROLE_KEY;
  const confirm =
    vars.CONFIRM_ISOLATED_TEST_PROJECT ?? stagingFile?.CONFIRM_ISOLATED_TEST_PROJECT;

  if (!url || !anonKey || confirm !== "YES_ISOLATED_TEST_DB" || (requireServiceKey && !serviceKey)) {
    throw new Error(
      `Aborted: Isolated staging configuration required (TEST_SUPABASE_URL=${APPROVED_STAGING_ORIGIN}, TEST_SUPABASE_ANON_KEY${
        requireServiceKey ? ", TEST_SUPABASE_SERVICE_ROLE_KEY" : ""
      }, CONFIRM_ISOLATED_TEST_PROJECT=YES_ISOLATED_TEST_DB). Never falls back to .env.local.`
    );
  }

  let parsedOrigin;
  try {
    parsedOrigin = new URL(url).origin;
  } catch {
    throw new Error("Aborted: TEST_SUPABASE_URL is malformed.");
  }

  if (
    url !== parsedOrigin ||
    parsedOrigin.includes(FORBIDDEN_PROD_REF) ||
    parsedOrigin !== APPROVED_STAGING_ORIGIN
  ) {
    throw new Error(
      `Aborted: Refusing to run against non-staging origin (${parsedOrigin}). Only staging ${APPROVED_STAGING_REF} is permitted; production ${FORBIDDEN_PROD_REF} is forbidden.`
    );
  }

  verifyStagingJwt(anonKey, "anon");
  if (serviceKey) {
    verifyStagingJwt(serviceKey, "service_role");
    if (serviceKey === anonKey) {
      throw new Error("Aborted: Anon and service_role credentials must be distinct.");
    }
  }

  /** @type {Record<string, string>} */
  const app = {
    NEXT_PUBLIC_SUPABASE_URL: APPROVED_STAGING_ORIGIN,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anonKey,
  };
  if (localOrigin) {
    app.NEXT_PUBLIC_APP_URL = localOrigin;
    app.NEXT_PUBLIC_SITE_URL = localOrigin;
  }

  /** @type {Record<string, string>} */
  const allowed = {
    ...app,
    TEST_SUPABASE_URL: APPROVED_STAGING_ORIGIN,
    TEST_SUPABASE_ANON_KEY: anonKey,
    CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
  };
  if (serviceKey) {
    allowed.TEST_SUPABASE_SERVICE_ROLE_KEY = serviceKey;
  }
  if (localOrigin) {
    allowed.PLAYWRIGHT_BASE_URL = localOrigin;
  }

  for (const source of [vars, ...(stagingFile ? [stagingFile] : [])]) {
    for (const [name, value] of Object.entries(source)) {
      if (value === undefined) continue;
      if (name === "BASE_URL" && value === "/") continue;
      if (CONFLICTING_ENV_RE.test(name)) {
        if (!Object.hasOwn(allowed, name) || value !== allowed[name]) {
          throw new Error(
            `Aborted: Conflicting or unapproved environment variable '${name}' detected.`
          );
        }
      }
    }
  }

  if (vars.__NEXT_PROCESSED_ENV || vars.__NEXT_PRIVATE_STANDALONE_CONFIG) {
    throw new Error("Aborted: Next internal environment override state is not allowed.");
  }

  if (approvalEnv) {
    const validValues = allowedApprovalValues ?? (expectedApproval ? [expectedApproval] : []);
    const actualApproval = vars[approvalEnv];
    if (!actualApproval || !validValues.includes(actualApproval)) {
      throw new Error(
        `Aborted: Explicit hosted staging approval required (${approvalEnv}=${validValues.join("|")}).`
      );
    }
  }

  return {
    supabaseUrl: APPROVED_STAGING_ORIGIN,
    parsedOrigin,
    anonKey,
    serviceKey,
    app,
  };
}

/**
 * Wraps fetch so Supabase test clients can only reach the approved staging origin.
 * @param {typeof fetch} [baseFetch]
 * @returns {typeof fetch}
 */
export function createStagingOriginPinnedFetch(baseFetch = globalThis.fetch) {
  return (input, init) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const targetOrigin = new URL(rawUrl).origin;
    if (targetOrigin.includes(FORBIDDEN_PROD_REF) || targetOrigin !== APPROVED_STAGING_ORIGIN) {
      throw new Error(`Refused outbound Supabase request to non-staging origin (${targetOrigin}).`);
    }
    return baseFetch(input, {
      ...init,
      redirect: "error",
      signal: init?.signal ?? AbortSignal.timeout(15000),
    });
  };
}
