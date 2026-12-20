import { afterEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import {
  APPROVED_STAGING_ORIGIN,
  APPROVED_STAGING_REF,
  E2E_LOCAL_ORIGIN,
  FORBIDDEN_PROD_REF,
  assertStagingEnvironment,
} from "../helpers/staging-env.mjs";
import { assertPortAvailable } from "../helpers/isolated-next-server.mjs";
import { getTestSupabaseClient } from "../helpers/supabase-test-client";
import { Run } from "../smoke/fixtures";

function makeJwt(payload: Record<string, unknown>, sig = "sig") {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.${sig}`;
}

const VALID_FUTURE_EXP = Math.floor(Date.now() / 1000) + 3600;
const VALID_ANON = makeJwt({ ref: APPROVED_STAGING_REF, role: "anon", exp: VALID_FUTURE_EXP }, "anon-sig");
const VALID_SERVICE = makeJwt({ ref: APPROVED_STAGING_REF, role: "service_role", exp: VALID_FUTURE_EXP }, "srv-sig");

const BASE_STAGING = {
  TEST_SUPABASE_URL: APPROVED_STAGING_ORIGIN,
  TEST_SUPABASE_ANON_KEY: VALID_ANON,
  TEST_SUPABASE_SERVICE_ROLE_KEY: VALID_SERVICE,
  CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
};

describe("QA-01 Staging Environment Safety & Production Rejection", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects missing config and never falls back to .env.local", () => {
    expect(() =>
      assertStagingEnvironment({
        vars: {},
        stagingFile: null,
      })
    ).toThrow(/Never falls back to \.env\.local/i);
  });

  it("rejects production project isuuitopdcplbmsbboel and wrong staging projects", () => {
    expect(() =>
      assertStagingEnvironment({
        vars: {
          ...BASE_STAGING,
          TEST_SUPABASE_URL: `https://${FORBIDDEN_PROD_REF}.supabase.co`,
        },
        stagingFile: null,
      })
    ).toThrow(/Refusing to run against non-staging origin/i);

    expect(() =>
      assertStagingEnvironment({
        vars: {
          ...BASE_STAGING,
          TEST_SUPABASE_URL: "https://otherproject.supabase.co",
        },
        stagingFile: null,
      })
    ).toThrow(/Refusing to run against non-staging origin/i);
  });

  it("rejects mismatched, swapped, expired, or malformed JWT credentials", () => {
    const expired = makeJwt({ ref: APPROVED_STAGING_REF, role: "anon", exp: 1000 });
    const wrongRef = makeJwt({ ref: FORBIDDEN_PROD_REF, role: "anon", exp: VALID_FUTURE_EXP });
    const wrongRole = makeJwt({ ref: APPROVED_STAGING_REF, role: "service_role", exp: VALID_FUTURE_EXP });

    for (const badAnon of [expired, wrongRef, wrongRole, "not-a-jwt", VALID_SERVICE]) {
      expect(() =>
        assertStagingEnvironment({
          vars: { ...BASE_STAGING, TEST_SUPABASE_ANON_KEY: badAnon },
          stagingFile: null,
        })
      ).toThrow();
    }

    expect(() =>
      assertStagingEnvironment({
        vars: { ...BASE_STAGING, TEST_SUPABASE_SERVICE_ROLE_KEY: VALID_ANON },
        stagingFile: null,
      })
    ).toThrow(/service_role JWT/i);
  });

  it("rejects conflicting inherited environment variables across NEXT_PUBLIC, DB, and app URL keys", () => {
    for (const [k, v] of Object.entries({
      NEXT_PUBLIC_SUPABASE_URL: `https://${FORBIDDEN_PROD_REF}.supabase.co`,
      DATABASE_URL: "postgres://postgres:secret@db.prod.supabase.co:5432/postgres",
      DB_URL: "postgres://other",
      PGHOST: "db.isuuitopdcplbmsbboel.supabase.co",
      PLAYWRIGHT_BASE_URL: "http://localhost:3001",
      NEXT_PUBLIC_APP_URL: "https://gymapra.com",
      SUPABASE_SERVICE_ROLE_KEY: VALID_SERVICE,
      __NEXT_PROCESSED_ENV: "true",
    })) {
      expect(() =>
        assertStagingEnvironment({
          vars: { ...BASE_STAGING, [k]: v },
          stagingFile: null,
          localOrigin: E2E_LOCAL_ORIGIN,
        })
      ).toThrow();
    }
  });

  it("requires explicit hosted approval when configured and pins shared Supabase client origin", async () => {
    vi.stubEnv("TEST_SUPABASE_URL", "");
    vi.stubEnv("GYMAPRA_HOSTED_TEST_APPROVED", "");
    expect(() => getTestSupabaseClient()).toThrow(/Aborted/);

    const cleanVars = {
      TEST_SUPABASE_URL: APPROVED_STAGING_ORIGIN,
      TEST_SUPABASE_ANON_KEY: VALID_ANON,
      CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
      GYMAPRA_HOSTED_TEST_APPROVED: "YES_STAGING_HOSTED_TESTS",
    };
    const verified = assertStagingEnvironment({
      vars: cleanVars,
      stagingFile: null,
      requireServiceKey: false,
      approvalEnv: "GYMAPRA_HOSTED_TEST_APPROVED",
      expectedApproval: "YES_STAGING_HOSTED_TESTS",
    });
    expect(verified.supabaseUrl).toBe(APPROVED_STAGING_ORIGIN);

    const { createStagingOriginPinnedFetch } = await import("../helpers/staging-env.mjs");
    const mockFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const pinned = createStagingOriginPinnedFetch(mockFetch);
    expect(() => pinned(`https://${FORBIDDEN_PROD_REF}.supabase.co/rest/v1/gyms`)).toThrow(
      /Refused outbound Supabase request to non-staging origin/i
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("QA-01 Direct Invocation Bypass & Playwright Isolation Guards", () => {
  const vitestCli = path.resolve(process.cwd(), "node_modules/vitest/vitest.mjs");
  const playwrightCli = path.resolve(process.cwd(), "node_modules/@playwright/test/cli.js");

  it.each([
    "tests/integration/database-invariants.test.ts",
    "tests/integration/phase-2-invitations.test.ts",
    "tests/integration/attendance-security-and-rpcs.isolated.test.ts",
    "tests/integration/quick-migration.isolated.test.ts",
  ])(
    "blocks direct vitest invocation of %s without explicit staging approval",
    (specFile) => {
      const res = spawnSync(process.execPath, [vitestCli, "run", specFile], {
        env: {
          NODE_ENV: "test",
          PATH: process.env.PATH,
          SYSTEMROOT: process.env.SYSTEMROOT,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          TEST_SUPABASE_URL: `https://${FORBIDDEN_PROD_REF}.supabase.co`,
          TEST_SUPABASE_ANON_KEY: VALID_ANON,
          TEST_SUPABASE_SERVICE_ROLE_KEY: VALID_SERVICE,
          CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
        },
        encoding: "utf8",
        timeout: 25_000,
      });
      expect(res.status).not.toBe(0);
    },
    30_000
  );

  it("blocks standalone sec03-sec04 harness without approval or with production target", () => {
    const res = spawnSync(
      process.execPath,
      ["tests/integration/sec03-sec04-db-verification.mjs"],
      {
        env: {
          ...BASE_STAGING,
          NODE_ENV: "test",
          PATH: process.env.PATH,
          SYSTEMROOT: process.env.SYSTEMROOT,
        },
        encoding: "utf8",
        timeout: 15_000,
      }
    );
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/Explicit hosted staging approval required/i);
  });

  it("removes existing-server reuse from playwright.config.ts and fails closed on missing approval or localhost:3001 conflict", () => {
    const pwConfig = readFileSync("playwright.config.ts", "utf8");
    expect(pwConfig).not.toContain("reuseExistingServer");
    expect(pwConfig).not.toContain("webServer");
    expect(pwConfig).toContain("./tests/e2e/server.js");

    const missingApproval = spawnSync(process.execPath, [playwrightCli, "test", "--list"], {
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
      },
      encoding: "utf8",
      timeout: 20_000,
    });
    expect(missingApproval.status).not.toBe(0);

    const conflictingBase = spawnSync(process.execPath, [playwrightCli, "test", "--list"], {
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        GYMAPRA_E2E_APPROVED: "YES_STAGING_E2E",
        PLAYWRIGHT_BASE_URL: "http://localhost:3001",
      },
      encoding: "utf8",
      timeout: 20_000,
    });
    expect(conflictingBase.status).not.toBe(0);
    expect(`${conflictingBase.stderr}\n${conflictingBase.stdout}`).toMatch(/Conflicting|Aborted/i);
  }, 30_000);

  it("rejects occupied loopback port rather than reusing an existing server", async () => {
    const occupied = createServer();
    await new Promise<void>((resolve) => occupied.listen(0, "127.0.0.1", () => resolve()));
    const addr = occupied.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    try {
      await expect(assertPortAvailable(port, "127.0.0.1")).rejects.toThrow(/server reuse disabled/i);
    } finally {
      await new Promise<void>((resolve) => occupied.close(() => resolve()));
    }
  });
});

describe("QA-01 Smoke Fixture Branch Modes", () => {
  function createMockRun() {
    const inserted: Array<{ table: string; values: Record<string, unknown> }> = [];
    const run = Object.create(Run.prototype) as Run;
    Object.assign(run as unknown as Record<string, unknown>, {
      tag: "faceface-abc",
      users: new Set<string>(),
      owners: new Set<string>(),
    });
    let seq = 0;
    (run as unknown as { user: (label: string) => Promise<{ id: string; email: string; password: string }> }).user =
      async (label: string) => ({
        id: `user-${label}-1`,
        email: `${label}-${run.tag}@gymapra-test.local`,
        password: "Smk!9-password",
      });
    (run as unknown as { insert: (table: string, values: Record<string, unknown>) => Promise<string> }).insert = async (
      table,
      values
    ) => {
      inserted.push({ table, values });
      return `${table}-${++seq}`;
    };
    return { run, inserted };
  }

  it("supports an explicit single-branch owner-operated gym without creating a second branch", async () => {
    const { run, inserted } = createMockRun();
    const single = await run.gym("owner", { branches: 1, branchName: "Single Branch HQ" });

    expect(single.branchCount).toBe(1);
    expect(single.other).toBeNull();
    expect(typeof single.branch).toBe("string");
    const branches = inserted.filter((row) => row.table === "branches");
    expect(branches).toHaveLength(1);
    expect(branches[0].values.name).toBe("Single Branch HQ");
  });

  it("preserves existing two-branch default fixture behavior", async () => {
    const { run, inserted } = createMockRun();
    const two = await run.gym("owner");

    expect(two.branchCount).toBe(2);
    expect(typeof two.other).toBe("string");
    expect(two.other).not.toBe(two.branch);
    const branches = inserted.filter((row) => row.table === "branches");
    expect(branches).toHaveLength(2);
    expect(branches.map((b) => b.values.name)).toEqual(["Smoke Central", "Smoke West"]);
  });
});

describe("QA-01-R1 Targeted Infrastructure Corrections", () => {
  it("pins SEC-03/04 anonClient fetch origin, uses onboard_workspace_v1, and scopes staff fixtures to admin", () => {
    const src = readFileSync("tests/integration/sec03-sec04-db-verification.mjs", "utf8");
    const anonBlock = src.match(/const anonClient = createClient\([\s\S]*?\}\);/);
    expect(anonBlock?.[0]).toContain("global: { fetch: pinnedFetch }");
    expect(src).not.toContain("create_owner_account_v2");
    expect(src).toContain('rpc("onboard_workspace_v1"');
    expect(src).not.toContain('owner1.client\n        .from("gym_users")');
    expect(src).not.toContain('owner1.client.from("user_branch_access")');
    expect(src).toContain('.from("gym_users")');
    expect(src).toContain('.from("user_branch_access")');
  });

  it("initializes payment-read-fault in tests/e2e/server.js and guards missing fault files in network.cjs", () => {
    const e2eServer = readFileSync("tests/e2e/server.js", "utf8");
    expect(e2eServer).toContain("e2eFaultFile");
    expect(e2eServer).toContain("extraFiles: [e2eFaultFile]");

    const netCjs = readFileSync("tests/smoke/network.cjs", "utf8");
    expect(netCjs).toContain("fs.existsSync(faultPath)");
  });

  it("enforces offline browser route isolation and service-worker blocking for tests/e2e", () => {
    const pwConfig = readFileSync("playwright.config.ts", "utf8");
    expect(pwConfig).toContain('serviceWorkers: "block"');

    const e2eFixtures = readFileSync("tests/e2e/fixtures.ts", "utf8");
    expect(e2eFixtures).toContain('process.env.GYMAPRA_E2E_OFFLINE === "1"');
    expect(e2eFixtures).toContain("context.route");
    expect(e2eFixtures).toContain("E2E_LOCAL_ORIGIN");
    expect(e2eFixtures).toContain('route.abort("blockedbyclient")');

    const landingSpec = readFileSync("tests/e2e/landing-and-navigation.spec.ts", "utf8");
    expect(landingSpec).toContain('from "./fixtures"');
  });
});
