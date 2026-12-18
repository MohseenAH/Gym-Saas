import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

export const APPROVED_STAGING_ORIGIN = "https://qlnixtidydervmkldiyw.supabase.co";
export const APPROVED_STAGING_REF = "qlnixtidydervmkldiyw";
export const FORBIDDEN_PROD_REF = "isuuitopdcplbmsbboel";

export class CleanupError extends Error {
  constructor(message, failures = []) {
    super(message);
    this.name = "CleanupError";
    this.failures = failures;
  }
}

function decodeJwtPayload(jwt) {
  if (typeof jwt !== "string") return null;
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function verifyStagingEnvironment(env = process.env) {
  const supabaseUrl = env.TEST_SUPABASE_URL;
  const anonKey = env.TEST_SUPABASE_ANON_KEY;
  const serviceKey = env.TEST_SUPABASE_SERVICE_ROLE_KEY;
  const confirm = env.CONFIRM_ISOLATED_TEST_PROJECT;

  if (!supabaseUrl || !anonKey || !serviceKey || confirm !== "YES_ISOLATED_TEST_DB") {
    throw new Error(
      "Aborted: Set TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY, TEST_SUPABASE_SERVICE_ROLE_KEY, and CONFIRM_ISOLATED_TEST_PROJECT=YES_ISOLATED_TEST_DB."
    );
  }

  let parsedOrigin;
  try {
    parsedOrigin = new URL(supabaseUrl).origin;
  } catch {
    throw new Error("Aborted: TEST_SUPABASE_URL is not a valid URL.");
  }

  if (supabaseUrl !== parsedOrigin || parsedOrigin.includes(FORBIDDEN_PROD_REF) || parsedOrigin !== APPROVED_STAGING_ORIGIN) {
    throw new Error(
      `Aborted: Refusing to run against non-staging origin (${parsedOrigin}). Only ${APPROVED_STAGING_ORIGIN} is permitted.`
    );
  }

  const nowSec = Date.now() / 1000;
  const anonPayload = decodeJwtPayload(anonKey);
  const servicePayload = decodeJwtPayload(serviceKey);

  if (
    !anonPayload ||
    (anonPayload.ref !== APPROVED_STAGING_REF ||
      anonPayload.role !== "anon" ||
      (!Number.isFinite(anonPayload.exp) || anonPayload.exp <= nowSec))
  ) {
    throw new Error("Aborted: TEST_SUPABASE_ANON_KEY does not match active staging anon JWT.");
  }

  if (
    !servicePayload ||
    (servicePayload.ref !== APPROVED_STAGING_REF ||
      servicePayload.role !== "service_role" ||
      (!Number.isFinite(servicePayload.exp) || servicePayload.exp <= nowSec))
  ) {
    throw new Error(
      "Aborted: TEST_SUPABASE_SERVICE_ROLE_KEY does not match active staging service_role JWT."
    );
  }

  return { supabaseUrl, parsedOrigin, anonKey, serviceKey };
}

/**
 * @param {{
 *   port: number;
 *   supabaseUrl: string;
 *   anonKey: string;
 *   serviceKey: string;
 *   hostEnv?: Record<string, string | undefined>;
 * }} params
 */
export function buildIsolatedChildEnv({
  port,
  supabaseUrl,
  anonKey,
  serviceKey,
  hostEnv = process.env,
}) {
  const safeHost = Object.fromEntries(
    Object.entries(hostEnv).filter(
      ([name, value]) =>
        Boolean(value) &&
        /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|COMSPEC|PATHEXT|NUMBER_OF_PROCESSORS)$/i.test(
          name
        )
    )
  );

  const localOrigin = `http://127.0.0.1:${port}`;
  return {
    ...safeHost,
    NODE_ENV: "production",
    __NEXT_PROCESSED_ENV: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    NEXT_PUBLIC_SITE_URL: localOrigin,
    NEXT_PUBLIC_APP_URL: localOrigin,
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
  };
}

export function createStagingAdminClient(supabaseUrl, serviceKey) {
  return createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => {
        const targetOrigin = new URL(input instanceof Request ? input.url : String(input)).origin;
        if (targetOrigin !== APPROVED_STAGING_ORIGIN) {
          throw new Error(`Refused non-staging admin request to ${targetOrigin}`);
        }
        return fetch(input, { ...init, redirect: "error", signal: init?.signal ?? AbortSignal.timeout(15000) });
      },
    },
  });
}

async function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);

  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

export async function terminateChildProcess(proc, timeoutMs = 5000) {
  if (!proc) return;
  try {
    proc.stdout?.destroy();
    proc.stderr?.destroy();
  } catch {
    // Ignore stream destroy errors
  }

  if (proc.exitCode != null || proc.signalCode != null) return;
  await new Promise((resolve, reject) => {
    const force = setTimeout(() => {
      try {
        if (process.platform === "win32" && proc.pid) {
          spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
            shell: false,
            windowsHide: true, timeout: 1000,
            stdio: "ignore",
          });
        }
        proc.kill("SIGKILL");
      } catch {
        // Ignore if already exited
      }
    }, timeoutMs);
    const deadline = setTimeout(() => finish(new Error("Server failed to exit")), timeoutMs + 1500);


    function finish(error) {
      clearTimeout(force);
      clearTimeout(deadline);
      if (error) reject(error);
      else resolve();
    }
    proc.once("exit", () => finish());
    proc.once("error", finish);
    try {
      proc.kill("SIGTERM");
    } catch (err) {
      finish(err);
    }
  });
}

export function assertStorageDenial(error) {
  if (!error || !(/row.level security|unauthori[sz]ed|permission denied|access denied/i.test(error.message)
    && [400,403].includes(Number(error.statusCode ?? error.status)))) {
    throw new Error("Unexpected Storage response instead of policy denial");
  }
}

function requireMissing(error) {
  if (!error || !(Number(error.statusCode ?? error.status) === 404 ||
      /^(404|object not found|the resource was not found)$/i.test(error.message))) {
    throw new Error("Storage did not confirm object absence");
  }
}

async function blobSha256(blob) {
  const buf = Buffer.from(await blob.arrayBuffer());
  return {
    byteLength: buf.byteLength,
    sha256: createHash("sha256").update(buf).digest("hex"),
  };
}

/**
 * Verifies an unauthorized Storage deletion attempt fails and leaves both the
 * physical object (content + downloadability) and DB reference intact.
 * @param {{
 *   directClient: any;
 *   authorizedReadClient?: any;
 *   admin: any;
 *   bucket: string;
 *   objectPath: string;
 *   verifyDbReference?: () => Promise<void>;
 * }} params
 */
export async function assertDirectStorageDeleteDenied({
  directClient,
  authorizedReadClient,
  admin,
  bucket,
  objectPath,
  verifyDbReference,
}) {
  // 1. Pre-check: confirm object exists and record content digest before deletion attempt
  const { data: preBlob, error: preErr } = await admin.storage
    .from(bucket)
    .download(objectPath);
  if (preErr || !preBlob) {
    throw new Error(
      `Pre-condition failed: ${bucket}/${objectPath} does not exist before deletion test (${preErr?.message || "empty"})`
    );
  }
  const preDigest = await blobSha256(preBlob);

  if (typeof verifyDbReference === "function") {
    await verifyDbReference();
  }

  // 2. Attempt unauthorized deletion with ordinary authenticated credentials
  const { data: delData, error: delErr } = await directClient.storage
    .from(bucket)
    .remove([objectPath]);

  // 3. Fail immediately if Storage API reports any deleted object
  if (delData?.length) {
    throw new Error(
      `SECURITY FAILURE: Unauthorized Storage deletion succeeded for ${bucket}/${objectPath}`
    );
  }

  if (delErr) assertStorageDenial(delErr);
  else if (!Array.isArray(delData)) throw new Error("Unexpected deletion response");

  // 4. Independently verify object still exists, is downloadable via authorized credentials, and bytes match
  const reader = authorizedReadClient ?? directClient;
  const { data: postBlob, error: postErr } = await reader.storage
    .from(bucket)
    .download(objectPath);
  if (postErr || !postBlob) {
    throw new Error(
      `SECURITY FAILURE: ${bucket}/${objectPath} is no longer downloadable after deletion attempt (${postErr?.message || "missing"})`
    );
  }
  const postDigest = await blobSha256(postBlob);
  if (postDigest.byteLength !== preDigest.byteLength || postDigest.sha256 !== preDigest.sha256) {
    throw new Error(
      `SECURITY FAILURE: ${bucket}/${objectPath} contents changed after unauthorized deletion attempt`
    );
  }

  // 5. Verify DB attachment reference remains unchanged
  if (typeof verifyDbReference === "function") {
    await verifyDbReference();
  }
}

/**
 * Verifies direct authenticated Storage upload or upsert replacement is blocked
 * and persisted storage + DB state remain intact.
 * @param {{
 *   directClient: any;
 *   authorizedReadClient?: any;
 *   admin: any;
 *   bucket: string;
 *   objectPath: string;
 *   buffer: Buffer;
 *   contentType?: string;
 *   mode?: "insert" | "replace";
 *   verifyDbReference?: () => Promise<void>;
 * }} params
 */
export async function assertDirectStorageUploadDenied({
  directClient,
  authorizedReadClient,
  admin,
  bucket,
  objectPath,
  buffer,
  contentType = "image/webp",
  mode = "insert",
  verifyDbReference,
}) {
  let preDigest = null;

  if (mode === "replace") {
    const { data: preBlob, error: preErr } = await admin.storage
      .from(bucket)
      .download(objectPath);
    if (preErr || !preBlob) {
      throw new Error(
        `Pre-condition failed: ${bucket}/${objectPath} missing before replace test (${preErr?.message || "empty"})`
      );
    }
    preDigest = await blobSha256(preBlob);
    if (typeof verifyDbReference === "function") {
      await verifyDbReference();
    }
  } else {
    const { data: existingBlob, error } = await admin.storage.from(bucket).download(objectPath);
    requireMissing(error);
    if (existingBlob) {
      throw new Error(`Pre-condition failed: ${bucket}/${objectPath} unexpectedly exists`);
    }
  }

  const { data: upData, error: upErr } = await directClient.storage
    .from(bucket)
    .upload(objectPath, buffer, { contentType, upsert: mode === "replace" });

  if (!upErr || upData?.path) {
    throw new Error(
      `SECURITY FAILURE: Direct authenticated Storage ${mode} succeeded for ${bucket}/${objectPath}`
    );
  }
  if (upErr) {
    assertStorageDenial(upErr);
  }

  if (mode === "replace" && preDigest) {
    const reader = authorizedReadClient ?? admin;
    const { data: postBlob, error: postErr } = await reader.storage
      .from(bucket)
      .download(objectPath);
    if (postErr || !postBlob) {
      throw new Error(
        `SECURITY FAILURE: ${bucket}/${objectPath} unreadable after overwrite attempt (${postErr?.message || "missing"})`
      );
    }
    const postDigest = await blobSha256(postBlob);
    if (postDigest.byteLength !== preDigest.byteLength || postDigest.sha256 !== preDigest.sha256) {
      throw new Error(
        `SECURITY FAILURE: ${bucket}/${objectPath} bytes were overwritten by direct Storage call`
      );
    }
  } else {
    const { data: postCheck, error } = await admin.storage.from(bucket).download(objectPath);
    requireMissing(error);
    if (postCheck) {
      throw new Error(
        `SECURITY FAILURE: Unauthorized uploaded object persisted at ${bucket}/${objectPath}`
      );
    }
  }

  if (typeof verifyDbReference === "function") {
    await verifyDbReference();
  }
}

async function runStep(failures, label, fn, stepTimeoutMs = 8000) {
  try {
    const res = await withTimeout(Promise.resolve().then(fn), stepTimeoutMs, label);
    if (res && typeof res === "object" && "error" in res && res.error) {
      const msg = res.error?.message || String(res.error);
      failures.push(`${label}: ${msg}`);
    }
    return res;
  } catch (err) {
    failures.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * @param {{
 *   admin: any;
 *   storageObjects?: Array<{ bucket: string; path: string }>;
 *   gymIds?: string[];
 *   accountIds?: string[];
 *   userIds?: string[];
 *   verifyStorage?: boolean;
 * }} params
 */
export async function cleanupRunFixtures({
  admin,
  storageObjects = [],
  folders = [],
  gymIds = [],
  accountIds = [],
  userIds = [],
  verifyStorage = true,
  verifyRows = false,
  verifyPersistence = false,
  log = () => {},
}) {
  const failures = [];
  log(`[cleanup] Cleaning ${storageObjects.length} storage object(s), ${gymIds.length} gym(s), ${userIds.length} user(s)...`);

  // A timed-out response can hide a newly committed upload. Discover only this run's folders.
  for (const {bucket,folder} of folders) {
    const root = folder.split("/")[0];
    if (!(bucket === "profile-avatars" ? userIds : gymIds).includes(root) || folder.includes("..")) {
      throw new Error("Unowned cleanup folder");
    }
    const listed = await runStep(failures,"list "+bucket+"/"+folder,() =>
      admin.storage.from(bucket).list(folder));
    for (const entry of listed?.data ?? []) {
      if (!/^[a-f0-9-]{36}\.webp$/i.test(entry.name)) {
        failures.push("Unexpected object in fixture folder");
        continue;
      }
      const path = folder + "/" + entry.name;
      if (!storageObjects.some(o => o.bucket === bucket && o.path === path)) {
        storageObjects.push({bucket,path});
      }
    }
  }
  for (const obj of storageObjects) {
    await runStep(failures, `storage.remove(${obj.bucket}/${obj.path})`, () =>
      admin.storage.from(obj.bucket).remove([obj.path])
    );
  }

  log("[cleanup] Removing gym fixtures");
  for (const gymId of gymIds) {
    for (const table of [
      // Offers are removed by the gym FK cascade. SEC-05-only projects have no
      // offers table, and FINAL-A grants the verifier SELECT without DELETE.
      "follow_up_activities",
      "follow_up_states",
      "attendance",
      "payments",
      "memberships",
      "storage_orphans",
      "expenses",
      "members",
      "gym_users",
    ]) {
      await runStep(failures, `delete ${table}(gym_id=${gymId})`, () =>
        admin.from(table).delete().eq("gym_id", gymId)
      );
    }
    const branchRes = await runStep(failures, `select branches(gym_id=${gymId})`, () =>
      admin.from("branches").select("id").eq("gym_id", gymId)
    );
    const branchIds = (branchRes?.data || []).map((b) => b.id).filter(Boolean);
    if (branchIds.length > 0) {
      await runStep(failures, `delete membership_plans(gym_id=${gymId})`, () =>
        admin.from("membership_plans").delete().in("branch_id", branchIds)
      );
    }
    await runStep(failures, `delete branches(gym_id=${gymId})`, () =>
      admin.from("branches").delete().eq("gym_id", gymId)
    );
    await runStep(failures, `delete gyms(id=${gymId})`, () =>
      admin.from("gyms").delete().eq("id", gymId)
    );
  }

  for (const accId of accountIds) {
    await runStep(failures, `delete accounts(id=${accId})`, () =>
      admin.from("accounts").delete().eq("id", accId)
    );
  }

  log("[cleanup] Removing profiles and Auth users");
  for (const uid of userIds) {
    await runStep(failures, `delete profiles(id=${uid})`, () =>
      admin.from("profiles").delete().eq("id", uid)
    );
    await runStep(failures, `deleteUser(id=${uid})`, () =>
      admin.auth.admin.deleteUser(uid)
    );
  }

  if (verifyPersistence && gymIds.length) {
    for (const table of ["offers","notices","follow_up_scripts","follow_up_activities","follow_up_states",
      "attendance","memberships","payments","members","expenses","branches","storage_orphans"]) {
      await runStep(failures,"verify "+table,async () => {
        const {data,error} = await admin.from(table).select("gym_id").in("gym_id",gymIds).limit(1);
        if (error) throw error;
        if (data?.length !== 0) throw new Error("Run rows remain");
      });
    }
  }
  if (verifyRows) {
    for (const [table, ids] of [["gyms",gymIds],["accounts",accountIds],["profiles",userIds]]) {
      if (!ids.length) continue;
      await runStep(failures,"verify "+table,async () => {
        const result = await admin.from(table).select("id").in("id",ids);
        if (result.error || result.data?.length !== 0) throw new Error("Could not confirm empty fixture set");
      });
    }
    for (const id of userIds) {
      await runStep(failures,"verify Auth "+id,async () => {
        const {error} = await admin.auth.admin.getUserById(id);
        if (error?.code !== "user_not_found" || error.status !== 404) throw new Error("Auth removal unconfirmed");
      });
    }
  }
  log("[cleanup] Checking storage");
  if (verifyStorage) {
    for (const obj of storageObjects) {
      const folder = obj.path.split("/").slice(0, -1).join("/");
      const fileName = obj.path.split("/").pop();
      const listRes = await runStep(failures, `storage.list(${obj.bucket}/${folder})`, () =>
        admin.storage.from(obj.bucket).list(folder)
      );
      const stillExists = !Array.isArray(listRes?.data) || listRes.data.some((f) => f.name === fileName);
      if (stillExists) {
        failures.push(`verify storage clean: ${obj.bucket}/${obj.path} still exists`);
      }
    }
  }

  if (failures.length > 0) {
    throw new CleanupError(
      `Fixture cleanup encountered ${failures.length} error(s):\n  - ${failures.join("\n  - ")}`,
      failures
    );
  }
  log("[cleanup] Fixture cleanup completed.");
}

export async function runWithCleanup({
  stopServer,
  runTests,
  cleanup,
  cleanupTimeoutMs = 120000,
  shutdownTimeoutMs = 8500,
}) {
  let shutdownError = null;
  let testError = null;
  let cleanupError = null;

  try {
    await runTests();
  } catch (err) {
    testError = err;
  } finally {
    try {
      await withTimeout(cleanup(), cleanupTimeoutMs, "Fixture cleanup");
    } catch (err) {
      cleanupError = err;
    } finally {
      try {
        await withTimeout(Promise.resolve().then(stopServer), shutdownTimeoutMs, "Server shutdown");
      } catch (err) {
        shutdownError = err;
      }
    }
  }

  return { testError, cleanupError, shutdownError };
}

export async function recoverSec05Run({ admin, runTag, apply = false }) {
  if (!/^sec05-[0-9a-f]{8}$/.test(runTag)) {
    throw new Error(`Invalid SEC-05 runTag format: ${runTag}`);
  }

  const gymName = `${runTag}-Gym1`;
  const { data: gyms, error: gymErr } = await admin
    .from("gyms")
    .select("id, account_id, name")
    .eq("name", gymName);
  if (gymErr) throw new Error(`Failed to query gyms: ${gymErr.message}`);

  const gymIds = (gyms || []).map((g) => g.id);
  const accountIds = Array.from(
    new Set((gyms || []).map((g) => g.account_id).filter(Boolean))
  );

  // Discover profiles strictly matching this exact runTag prefix
  const { data: profiles, error: profErr } = await admin
    .from("profiles")
    .select("id, full_name")
    .like("full_name", `${runTag}-%`);
  if (profErr) throw new Error(`Failed to query profiles: ${profErr.message}`);

  const verifiedUserIds = [];
  for (const prof of profiles || []) {
    const { data: authData, error: authErr } = await admin.auth.admin.getUserById(prof.id);
    if (authErr) {
      throw new Error(`Failed to inspect auth user ${prof.id}: ${authErr.message}`);
    }
    const email = authData?.user?.email || "";
    if (authData?.user?.app_metadata?.sec05_run !== runTag || !email.startsWith(`${runTag}-`) || !email.endsWith("@gymapra-test.local")) {
      throw new Error(
        `Refusing recovery: profile ${prof.id} email (${email}) failed ownership marker check for ${runTag}`
      );
    }
    verifiedUserIds.push(prof.id);
  }

  for (const accountId of accountIds) {
    const {data,error} = await admin.from("accounts").select("owner_id").eq("id",accountId);
    if (error || data?.length !== 1 || !verifiedUserIds.includes(data[0].owner_id)) {
      throw new Error("Refusing recovery: unverified account ownership");
    }
    const linked = await admin.from("gyms").select("id").eq("account_id",accountId);
    if (linked.error || linked.data?.length !== 1 || !gymIds.includes(linked.data[0].id)) {
      throw new Error("Refusing recovery: unrelated workspace");
    }
  }
  const counts = {
    runTag,
    gymIds,
    accountIds,
    userIds: verifiedUserIds,
  };

  if (!apply) {
    return { applied: false, ...counts };
  }

  await cleanupRunFixtures({
    admin,
    storageObjects: [],
    gymIds,
    accountIds,
    userIds: verifiedUserIds,
    verifyStorage: false,
  });

  return { applied: true, ...counts };
}

/**
 * Ensures forced interruption (SIGINT / SIGTERM) stops server + cleans fixtures cleanly
 * with a non-zero exit code (130 / 143) and never silently reports passing verification.
 * @param {{
 *   processObj?: { on: Function; off: Function; exit: Function };
 *   cleanupTimeoutMs?: number;
 *   onInterrupt?: (signal: string) => Promise<void> | void;
 *   log?: (...args: any[]) => void;
 * }} [options]
 */
export function createInterruptionMonitor({
  processObj = process,
  cleanupTimeoutMs = 15000,
  onInterrupt,
  log = console.error,
} = {}) {
  /** @type {string | null} */
  let interruptedSignal = null;
  /** @type {number | null} */
  let exitCode = null;
  /** @type {Promise<void> | null} */
  let abortPromise = null;

  function trigger(signal) {
    if (interruptedSignal) return abortPromise;
    interruptedSignal = signal;
    exitCode = signal === "SIGTERM" ? 143 : 130;
    log(
      `ABORTED: Forced interruption (${signal}) received before completion — SEC-05 staging verification incomplete.`
    );
    abortPromise = (async () => {
      if (onInterrupt) {
        try {
          await withTimeout(
            Promise.resolve().then(() => onInterrupt(signal)),
            cleanupTimeoutMs,
            "Interruption cleanup"
          );
        } catch (err) {
          log("INTERRUPTION CLEANUP ERROR:", err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return abortPromise;
  }

  const onSigint = () => {
    void trigger("SIGINT").finally(() => processObj.exit(130));
  };
  const onSigterm = () => {
    void trigger("SIGTERM").finally(() => processObj.exit(143));
  };

  processObj.on("SIGINT", onSigint);
  processObj.on("SIGTERM", onSigterm);

  return {
    get interruptedSignal() {
      return interruptedSignal;
    },
    get exitCode() {
      return exitCode;
    },
    trigger,
    detach() {
      processObj.off("SIGINT", onSigint);
      processObj.off("SIGTERM", onSigterm);
    },
  };
}
