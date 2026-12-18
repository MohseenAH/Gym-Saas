import { describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  assertDirectStorageDeleteDenied,
  assertDirectStorageUploadDenied,
  buildIsolatedChildEnv,
  CleanupError,
  cleanupRunFixtures,
  createInterruptionMonitor,
  recoverSec05Run,
  runWithCleanup,
  terminateChildProcess,
  verifyStagingEnvironment,
} from "../integration/sec05-storage-cleanup.mjs";

function makeFakeJwt(payloadObj: Record<string, unknown>) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  return `${header}.${payload}.sig`;
}

/**
 * Simulates Supabase PostgrestFilterBuilder: a PromiseLike thenable WITHOUT .catch().
 */
function makePostgrestThenable<T>(result: T) {
  return {
    then(onFulfilled: (val: T) => unknown, onRejected?: (err: unknown) => unknown) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
}

function makeMockAdmin(opts?: {
  deleteErrors?: Record<string, string>;
  storageRemoveError?: string;
  authDeleteError?: string;
  gymsData?: Array<{ id: string; account_id: string; name: string }>;
  profilesData?: Array<{ id: string; full_name: string }>;
  userEmailById?: Record<string, string>;
}) {
  const calls: string[] = [];
  return {
    calls,
    admin: {
      storage: {
        from: (bucket: string) => ({
          remove: async (paths: string[]) => {
            calls.push(`storage.remove:${bucket}:${paths.join(",")}`);
            if (opts?.storageRemoveError) return { error: { message: opts.storageRemoveError } };
            return { error: null };
          },
          list: async () => ({ data: [], error: null }),
        }),
      },
      from: (table: string) => ({
        select: () => ({
          eq: () =>
            makePostgrestThenable({
              data:
                table === "accounts"
                  ? [{ owner_id: "u1" }]
                  : table === "branches"
                    ? [{ id: "fixture-branch" }]
                    : opts?.gymsData ?? [],
              error: null,
            }),
          like: () => makePostgrestThenable({ data: opts?.profilesData ?? [], error: null }),
        }),
        delete: () => ({
          eq: (col: string, val: string) => {
            calls.push(`delete:${table}:${col}=${val}`);
            const errMsg = opts?.deleteErrors?.[table];
            return makePostgrestThenable({ error: errMsg ? { message: errMsg } : null });
          },
          in: (col: string, vals: string[]) => {
            calls.push(`delete:${table}:${col}in(${vals.join(",")})`);
            const errMsg = opts?.deleteErrors?.[table];
            return makePostgrestThenable({ error: errMsg ? { message: errMsg } : null });
          },
        }),
      }),
      auth: {
        admin: {
          getUserById: async (uid: string) => ({
            data: { user: { id: uid, app_metadata: {sec05_run:"sec05-8cecd73c"}, email: opts?.userEmailById?.[uid] ?? "" } },
            error: null,
          }),
          deleteUser: async (uid: string) => {
            calls.push(`deleteUser:${uid}`);
            return { error: opts?.authDeleteError ? { message: opts.authDeleteError } : null };
          },
        },
      },
    },
  };
}

describe("SEC-05 Cleanup, Recovery & Isolation Harness", () => {
  it("executes awaited cleanup without .catch() on PostgREST builders", async () => {
    const { admin, calls } = makeMockAdmin();
    await cleanupRunFixtures({
      admin,
      storageObjects: [{ bucket: "gym-assets", path: "g1/logos/f1.webp" }],
      gymIds: ["gym-1"],
      accountIds: ["acc-1"],
      userIds: ["user-1"],
    });

    expect(calls).toContain("storage.remove:gym-assets:g1/logos/f1.webp");
    expect(calls).toContain("delete:expenses:gym_id=gym-1");
    expect(calls).toContain("delete:gyms:id=gym-1");
    expect(calls).toContain("delete:accounts:id=acc-1");
    expect(calls).toContain("delete:profiles:id=user-1");
    expect(calls).toContain("deleteUser:user-1");
  });

  it("collects returned Supabase errors without aborting remaining cleanup steps", async () => {
    const { admin, calls } = makeMockAdmin({
      deleteErrors: { expenses: "FK error" },
      storageRemoveError: "Storage timeout",
      authDeleteError: "Auth error",
    });

    await expect(
      cleanupRunFixtures({
        admin,
        storageObjects: [{ bucket: "member-avatars", path: "g1/m1/f1.webp" }],
        gymIds: ["gym-1"],
        accountIds: ["acc-1"],
        userIds: ["user-1"],
      })
    ).rejects.toThrow(CleanupError);

    // Remaining cleanup steps still ran despite earlier errors
    expect(calls).toContain("delete:gyms:id=gym-1");
    expect(calls).toContain("delete:accounts:id=acc-1");
    expect(calls).toContain("deleteUser:user-1");
  });

  it("preserves original testError and cleanupError separately while still stopping server", async () => {
    const stopServer = vi.fn();
    const origErr = new Error("Assertion failed: status 500");
    const cleanErr = new CleanupError("Cleanup failed");

    const res = await runWithCleanup({
      stopServer,
      runTests: async () => {
        throw origErr;
      },
      cleanup: async () => {
        throw cleanErr;
      },
    });

    expect(res.testError).toBe(origErr);
    expect(res.cleanupError).toBe(cleanErr);
    expect(stopServer).toHaveBeenCalledTimes(1);
  });

  it("overrides both public key aliases and both localhost URL aliases while stripping host secrets", () => {
    const env = buildIsolatedChildEnv({
      port: 4321,
      supabaseUrl: "https://qlnixtidydervmkldiyw.supabase.co",
      anonKey: "anon-key-123",
      serviceKey: "service-key-456",
      hostEnv: {
        PATH: "/usr/bin",
        NEXT_PUBLIC_SUPABASE_URL: "https://isuuitopdcplbmsbboel.supabase.co",
        DATABASE_URL: "postgres://prod",
      },
    });

    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("https://qlnixtidydervmkldiyw.supabase.co");
    expect(env.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe("anon-key-123");
    expect(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe("anon-key-123");
    expect(env.NEXT_PUBLIC_SITE_URL).toBe("http://127.0.0.1:4321");
    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://127.0.0.1:4321");
    expect(env.SUPABASE_SERVICE_ROLE_KEY).toBe("service-key-456");
    expect("DATABASE_URL" in env).toBe(false);
  });

  it("validates staging JWT ref/role and rejects production origin", () => {
    const future = Math.floor(Date.now() / 1000) + 3600;
    const goodAnon = makeFakeJwt({ ref: "qlnixtidydervmkldiyw", role: "anon", exp: future });
    const goodSvc = makeFakeJwt({ ref: "qlnixtidydervmkldiyw", role: "service_role", exp: future });
    const prodAnon = makeFakeJwt({ ref: "isuuitopdcplbmsbboel", role: "anon", exp: future });

    expect(() =>
      verifyStagingEnvironment({
        TEST_SUPABASE_URL: "https://qlnixtidydervmkldiyw.supabase.co",
        TEST_SUPABASE_ANON_KEY: goodAnon,
        TEST_SUPABASE_SERVICE_ROLE_KEY: goodSvc,
        CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
      })
    ).not.toThrow();

    expect(() =>
      verifyStagingEnvironment({
        TEST_SUPABASE_URL: "https://qlnixtidydervmkldiyw.supabase.co",
        TEST_SUPABASE_ANON_KEY: prodAnon,
        TEST_SUPABASE_SERVICE_ROLE_KEY: goodSvc,
        CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
      })
    ).toThrow(/anon JWT/);
  });

  it("enforces ownership markers in guarded recovery for sec05-8cecd73c", async () => {
    const { admin: badAdmin } = makeMockAdmin({
      gymsData: [{ id: "g1", account_id: "a1", name: "sec05-8cecd73c-Gym1" }],
      profilesData: [{ id: "u1", full_name: "sec05-8cecd73c-owner" }],
      userEmailById: { u1: "real-customer@gmail.com" },
    });

    await expect(
      recoverSec05Run({ admin: badAdmin, runTag: "sec05-8cecd73c", apply: true })
    ).rejects.toThrow(/ownership marker check/);

    const { admin: goodAdmin, calls } = makeMockAdmin({
      gymsData: [{ id: "g1", account_id: "a1", name: "sec05-8cecd73c-Gym1" }],
      profilesData: [{ id: "u1", full_name: "sec05-8cecd73c-owner" }],
      userEmailById: { u1: "sec05-8cecd73c-owner@gymapra-test.local" },
    });

    const checkRes = await recoverSec05Run({
      admin: goodAdmin,
      runTag: "sec05-8cecd73c",
      apply: false,
    });
    expect(checkRes.applied).toBe(false);
    expect(calls).toEqual([]);

    const applyRes = await recoverSec05Run({
      admin: goodAdmin,
      runTag: "sec05-8cecd73c",
      apply: true,
    });
    expect(applyRes.applied).toBe(true);
    expect(calls).toContain("delete:membership_plans:branch_idin(fixture-branch)");
    expect(calls).not.toContain("delete:offers:gym_id=g1");
    expect(calls).toContain("delete:gyms:id=g1");
    expect(calls).toContain("deleteUser:u1");
  });
});

describe("persisted Storage denial", () => {
  const attempt = (data: unknown, after = "image", error: unknown = null) => {
    const adminDownload = vi.fn().mockResolvedValueOnce({ data: new Blob(["image"]) });
    const authDownload = vi.fn().mockResolvedValueOnce({
      data: after ? new Blob([after]) : null,
      error: after ? null : { message: "Object not found" },
    });
    const verifyDbReference = vi.fn();
    const result = assertDirectStorageDeleteDenied({
      admin: { storage: { from: () => ({ download: adminDownload }) } },
      directClient: {
        storage: { from: () => ({ remove: async () => ({ data, error }), download: authDownload }) },
      },
      bucket: "member-avatars",
      objectPath: "fixture",
      verifyDbReference,
    });
    return { result, verifyDbReference, authDownload };
  };
  it("accepts an empty delete only with unchanged bytes and references", async () => {
    const check = attempt([]);
    await check.result;
    expect(check.verifyDbReference).toHaveBeenCalledTimes(2);
    expect(check.authDownload).toHaveBeenCalledTimes(1);
    await expect(attempt([], "other").result).rejects.toThrow(/contents changed/);
    await expect(attempt([], "").result).rejects.toThrow(/no longer/);
    await expect(attempt(["fixture"]).result).rejects.toThrow(/succeeded/);
    await expect(attempt(null, "image", new Error("network")).result).rejects.toThrow(/Unexpected/);
  });

  it("verifies persisted state for direct Storage upload & replace denials", async () => {
    const rlsErr = { message: "new row violates row-level security policy", statusCode: "403" };
    await expect(
      assertDirectStorageUploadDenied({
        admin: { storage: { from: () => ({ download: async () => ({ data: null, error: { message: "404" } }) }) } },
        directClient: { storage: { from: () => ({ upload: async () => ({ data: null, error: rlsErr }) }) } },
        bucket: "member-avatars",
        objectPath: "g/m/new.webp",
        buffer: Buffer.from("webp"),
        mode: "insert",
      })
    ).resolves.toBeUndefined();

    // Fails if direct replace mutates stored bytes
    await expect(
      assertDirectStorageUploadDenied({
        admin: { storage: { from: () => ({ download: async () => ({ data: new Blob(["original"]) }) }) } },
        authorizedReadClient: {
          storage: { from: () => ({ download: async () => ({ data: new Blob(["tampered"]) }) }) },
        },
        directClient: { storage: { from: () => ({ upload: async () => ({ data: null, error: rlsErr }) }) } },
        bucket: "member-avatars",
        objectPath: "g/m/existing.webp",
        buffer: Buffer.from("tampered"),
        mode: "replace",
      })
    ).rejects.toThrow(/bytes were overwritten/);
  });

  it("reports shutdown even when tests and cleanup fail", async () => {
    const fail = async () => { throw new Error("failed"); };
    const errors = await runWithCleanup({ runTests: fail, cleanup: fail, stopServer: fail });
    expect(errors.shutdownError).toBeInstanceOf(Error);
    expect(errors.testError).toBeInstanceOf(Error);
    expect(errors.cleanupError).toBeInstanceOf(Error);
  });

  it("terminates a live child process cleanly and handles forced signal interruption with non-zero exit", async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });
    await terminateChildProcess(child, 500);
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);

    const fakeProc = new EventEmitter() as EventEmitter & { exit: ReturnType<typeof vi.fn> };
    fakeProc.exit = vi.fn();
    const cleanupCalled = vi.fn();
    const monitor = createInterruptionMonitor({
      processObj: fakeProc,
      onInterrupt: cleanupCalled,
      log: vi.fn(),
    });

    fakeProc.emit("SIGINT");
    await new Promise((r) => setTimeout(r, 20));
    expect(monitor.interruptedSignal).toBe("SIGINT");
    expect(monitor.exitCode).toBe(130);
    expect(cleanupCalled).toHaveBeenCalledWith("SIGINT");
    expect(fakeProc.exit).toHaveBeenCalledWith(130);
    monitor.detach();
  });
});
