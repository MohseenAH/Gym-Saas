/**
 * GymApra V2 — SEC-05 Isolated Staging Storage Integration Harness
 *
 * Exercises:
 *   1. Real Next.js loopback server (/api/storage/upload, /signed-url, /remove)
 *      configured strictly against isolated staging (qlnixtidydervmkldiyw).
 *   2. Direct Supabase Storage API bypass attempts (upload, remove, list).
 *   3. Direct PostgreSQL column/trigger/RPC attachment integrity checks.
 *   4. Role x Bucket x Branch authorization matrix, concurrency CAS & cleanup.
 *
 * Usage:
 *   cd v2
 *   With owner approval set GYMAPRA_SEC05_APPROVED=YES_STAGING_STORAGE, then run
 *   node --env-file=.env.staging.local tests/integration/sec05-storage-staging.mjs --final-a
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import sharp from "sharp";
import {
  APPROVED_STAGING_ORIGIN,
  terminateChildProcess, assertDirectStorageDeleteDenied, assertDirectStorageUploadDenied, assertStorageDenial,
  buildIsolatedChildEnv,
  cleanupRunFixtures,
  createInterruptionMonitor,
  createStagingAdminClient,
  runWithCleanup,
  verifyStagingEnvironment,
} from "./sec05-storage-cleanup.mjs";

let SUPABASE_URL;
let ANON_KEY;
let SERVICE_KEY;
try {
  if (process.argv.slice(2).some(arg => !["--local-build-check","--final-a"].includes(arg))) {
    throw new Error("Aborted: unknown staging option");
  }
  const verified = process.argv.includes("--local-build-check")
    ? {supabaseUrl:APPROVED_STAGING_ORIGIN,anonKey:"offline-anon",serviceKey:"offline-service"}
    : verifyStagingEnvironment(process.env);
  if (!process.argv.includes("--local-build-check") && process.env.GYMAPRA_SEC05_APPROVED !== "YES_STAGING_STORAGE") {
    throw new Error("Aborted: owner-approved staging run required.");
  }
  SUPABASE_URL = verified.supabaseUrl;
  ANON_KEY = verified.anonKey;
  SERVICE_KEY = verified.serviceKey;
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}

// Bound Supabase client calls, including Auth and Storage requests.
const nativeFetch = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const timeout = AbortSignal.timeout(30000);
  const signal = init.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
  return nativeFetch(input, { ...init, signal, redirect: "error" });
};
const admin = createStagingAdminClient(SUPABASE_URL, SERVICE_KEY);

const runTag = `sec05-${randomUUID().slice(0, 8)}`;
console.log("Run",runTag);
const createdUserIds = [];
const createdAccountIds = [];
const createdGymIds = [];
const uploadFolders = new Map();
const createdStorageObjects = []; // Array<{ bucket: string, path: string }>

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function startLoopbackServer(port) {
  const childEnv = buildIsolatedChildEnv({
    port,
    supabaseUrl: SUPABASE_URL,
    anonKey: ANON_KEY,
    serviceKey: SERVICE_KEY,
  });

  // Same dotenv-free source allowlist as the Playwright smoke runner.
  const root = path.resolve(".next");
  mkdirSync(root, { recursive: true });
  const cwd = mkdtempSync(path.join(root, "sec05-"));
  process.once("exit", () => {
    if (path.dirname(cwd) === root && path.basename(cwd).startsWith("sec05-")) {
      rmSync(cwd, {recursive:true,force:true,maxRetries:3});
    }
  });
  for (const file of ["app","lib","components","public","styles","tsconfig.json",
    "next.config.ts","postcss.config.mjs","proxy.ts","package.json"]) {
    cpSync(file, path.join(cwd,file), {recursive:true,filter: src => !path.basename(src).startsWith(".env")});
  }
  const probe = randomUUID();
  writeFileSync(path.join(cwd,"public","sec05-probe.png"),probe);
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");

  console.log("[1/5] Building Next.js with isolated staging NEXT_PUBLIC_* configuration...");
  const buildRes = spawnSync(process.execPath, [nextBin, "build", "--webpack"], {
    cwd,
    env: childEnv,
    stdio: process.argv.includes("--local-build-check") ? "inherit" : "ignore", timeout: 600_000, killSignal: "SIGKILL",
    shell: false,
  });
  if (buildRes.status !== 0) {
    throw new Error(`Staging Next.js build failed with status ${buildRes.status}`);
  }
  if (process.argv.includes("--local-build-check")) {
    const assets = path.join(cwd, ".next", "static");
    const files = readdirSync(assets, { recursive: true });
    assert.ok(!files.some(file => file.endsWith(".map")), "Unexpected browser source maps");
    const scripts = files.filter(file => file.endsWith(".js"));
    assert.ok(scripts.length > 0, "Missing browser output");
    let sawPublicKey = false;
    for (const file of scripts) {
      const bytes = readFileSync(path.join(assets, file));
      sawPublicKey ||= bytes.includes(ANON_KEY);
      assert.ok(!bytes.includes(SERVICE_KEY), "Server credential marker found in browser output");
    }
    assert.ok(sawPublicKey, "Missing public credential control");
    console.log("Browser credential boundary and source maps verified", scripts.length, "scripts");
    Object.assign(childEnv, {
      NODE_OPTIONS: '--require="' + path.resolve("tests/smoke/network.cjs").replaceAll("\\", "/") + '"',
      SMOKE_OFFLINE: "1", SMOKE_DIR: cwd, SMOKE_LOCAL: childEnv.NEXT_PUBLIC_APP_URL,
    });
  }

  console.log(`[2/5] Starting isolated loopback Next.js server on 127.0.0.1:${port}...`);
  const serverProc = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd,
      env: childEnv,
      stdio: "ignore",
      shell: false,
    }
  );

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/sec05-probe.png`, { redirect: "manual", signal: AbortSignal.timeout(3000) });
      if (res.status === 200 && (await res.text()) === probe && serverProc.exitCode === null) return { serverProc, baseUrl };
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  await terminateChildProcess(serverProc);
  throw new Error("Loopback Next.js staging server failed to start within 30s.");
}

async function createAuthedUser(label) {
  const email = `${runTag}-${label}@gymapra-test.local`;
  const password = `Sec05Pass!${randomUUID()}`;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { sec05_run: runTag },
    user_metadata: { full_name: `${runTag}-${label}` },
  });
  if (createErr || !created.user) {
    throw new Error(`Failed to create test user ${label}: ${createErr?.message}`);
  }
  createdUserIds.push(created.user.id);

  const {error: profileError} = await admin.from("profiles").upsert({
    id: created.user.id,
    full_name: `${runTag}-${label}`,
    phone: `+9199000${Math.floor(10000 + Math.random() * 89999)}`,
  });

  assert.ifError(profileError);
  const cookieJar = new Map();
  const ssrClient = createServerClient(SUPABASE_URL, ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    cookies: {
      getAll() {
        return Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value }));
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          if (value) cookieJar.set(name, value);
          else cookieJar.delete(name);
        }
      },
    },
  });

  const { data: signInData, error: signInErr } = await ssrClient.auth.signInWithPassword({
    email,
    password,
  });
  await ssrClient.auth.stopAutoRefresh?.();
  if (signInErr || !signInData.session) {
    throw new Error(`Failed to sign in ${label}: ${signInErr?.message}`);
  }

  const cookieHeader = Array.from(cookieJar.entries())
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("; ");

  const directClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${signInData.session.access_token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return {
    userId: created.user.id,
    email,
    cookieHeader,
    directClient,
  };
}

async function makePngBuffer(width = 128, height = 128) {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 249, g: 115, b: 22, alpha: 0.9 },
    },
  })
    .png()
    .toBuffer();
}

async function apiUpload(baseUrl, cookieHeader, { category, gymId, entityId, fileBuffer, mimeType = "image/png", filename = "test.png", expectedPreviousPath }) {
  const bucket = {gym_logo:"gym-assets",member_avatar:"member-avatars",
    expense_receipt:"expense-receipts",profile_avatar:"profile-avatars"}[category];
  const folder = category === "profile_avatar" ? entityId :
    category === "gym_logo" ? gymId + "/logos" : gymId + "/" + entityId;
  assert.ok(category === "profile_avatar" ? createdUserIds.includes(entityId) : createdGymIds.includes(gymId));
  uploadFolders.set(bucket + "/" + folder, {bucket,folder});
  const form = new FormData();
  form.append("category", category);
  form.append("entityId", entityId);
  if (gymId) form.append("gymId", gymId);
  if (expectedPreviousPath !== undefined) {
    form.append("expectedPreviousPath", expectedPreviousPath ?? "");
  }
  form.append("file", new Blob([fileBuffer], { type: mimeType }), filename);

  const res = await fetch(`${baseUrl}/api/storage/upload`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: cookieHeader ? { Cookie: cookieHeader } : {},
    body: form,
  });
  const json = await res.json().catch(() => ({}));
  if (res.ok && json?.path) {
    assert.equal(path.posix.dirname(json.path),folder,"Unexpected fixture upload namespace");
    assert.match(path.posix.basename(json.path),/^[a-f0-9-]{36}\.webp$/i);
    createdStorageObjects.push({ bucket, path: json.path });
  }
  return { status: res.status, json };
}

async function apiSignedUrl(baseUrl, cookieHeader, payload) {
  const res = await fetch(`${baseUrl}/api/storage/signed-url`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: {
      "Content-Type": "application/json",
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    body: JSON.stringify(payload),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function apiRemove(baseUrl, cookieHeader, payload) {
  const res = await fetch(`${baseUrl}/api/storage/remove`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: {
      "Content-Type": "application/json",
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    body: JSON.stringify(payload),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function run() {
  console.log(`SEC-05 Staging Integration (${runTag}) against ${APPROVED_STAGING_ORIGIN}`);
  if (process.argv.includes("--local-build-check")) {
    const { serverProc, baseUrl } = await startLoopbackServer(await getFreePort());
    try {
      const { checkRuntime } = await import("./core-runtime-local.mjs");
      await checkRuntime(baseUrl, nativeFetch);
    } finally {
      await terminateChildProcess(serverProc);
    }
    console.log("Local build, isolated startup and shutdown passed.");
    process.exit(0);
  }
  // Verify both keys with the allowlisted server before any fixture mutations.
  const anonCheck = await fetch(SUPABASE_URL + "/auth/v1/settings", {
    headers: {apikey: ANON_KEY}, redirect:"error", signal:AbortSignal.timeout(15000)
  });
  assert.equal(anonCheck.status,200,"Staging anon credential rejected");
  const authCheck = await admin.auth.admin.listUsers({page:1,perPage:1});
  assert.ifError(authCheck.error);
  const port = await getFreePort();
  const { serverProc, baseUrl } = await startLoopbackServer(port);

  let cleanupPromise = null;
  const runCleanupOnce = () => {
    if (!cleanupPromise) {
      cleanupPromise = cleanupRunFixtures({
        admin,
        storageObjects: createdStorageObjects,
        folders: [...uploadFolders.values()],
        gymIds: createdGymIds,
        accountIds: createdAccountIds,
        userIds: createdUserIds,
        verifyStorage: true,
        verifyRows: true,
        verifyPersistence: process.argv.includes("--final-a"),
        log: console.log,
      });
    }
    return cleanupPromise;
  };

  let shutdownPromise = null;
  const stopServerOnce = () => {
    if (!shutdownPromise) {
      shutdownPromise = terminateChildProcess(serverProc);
    }
    return shutdownPromise;
  };

  const monitor = createInterruptionMonitor({
    cleanupTimeoutMs: 130000,
    onInterrupt: async () => {
      try { await stopServerOnce(); } finally { await runCleanupOnce(); }
    },
  });

  const { testError, cleanupError, shutdownError } = await runWithCleanup({
    stopServer: stopServerOnce,
    cleanup: runCleanupOnce,
    runTests: async () => {
      console.log("[3/5] Verifying private buckets & provisioning isolated fixtures...");
      // 1. Verify private buckets
      const { data: buckets, error: bErr } = await admin.storage.listBuckets();
    assert.ifError(bErr);
    for (const id of ["gym-assets", "member-avatars", "expense-receipts", "profile-avatars"]) {
      const b = buckets?.find((x) => x.id === id);
      assert.ok(b && b.public === false, `Bucket ${id} must be private`);
    }

    // 2. Provision isolated fixtures
    const owner = await createAuthedUser("owner");
    const partner = await createAuthedUser("partner");
    const managerA = await createAuthedUser("managerA");
    const staffA = await createAuthedUser("staffA");
    const trainerA = await createAuthedUser("trainerA");
    const suspended = await createAuthedUser("suspended");
    const noBranch = await createAuthedUser("noBranch");
    const crossOwner = await createAuthedUser("crossOwner");

    const { data: acc1 } = await admin
      .from("accounts")
      .insert({ owner_id: owner.userId, subscription_tier: "pro" })
      .select("id")
      .single().throwOnError();
    createdAccountIds.push(acc1.id);

    const { data: gym1 } = await admin
      .from("gyms")
      .insert({ account_id: acc1.id, name: `${runTag}-Gym1` })
      .select("id")
      .single().throwOnError();
    createdGymIds.push(gym1.id);

    const { data: branchA } = await admin
      .from("branches")
      .insert({ gym_id: gym1.id, name: "Branch A", is_active: true })
      .select("id")
      .single().throwOnError();
    const { data: branchB } = await admin
      .from("branches")
      .insert({ gym_id: gym1.id, name: "Branch B", is_active: true })
      .select("id")
      .single().throwOnError();

    const { data: guRows } = await admin
      .from("gym_users")
      .insert([
        { gym_id: gym1.id, user_id: owner.userId, role: "owner", status: "active" },
        { gym_id: gym1.id, user_id: partner.userId, role: "partner", status: "active" },
        { gym_id: gym1.id, user_id: managerA.userId, role: "manager", status: "active" },
        { gym_id: gym1.id, user_id: staffA.userId, role: "staff", status: "active" },
        { gym_id: gym1.id, user_id: trainerA.userId, role: "trainer", status: "active" },
        { gym_id: gym1.id, user_id: suspended.userId, role: "staff", status: "suspended" },
        { gym_id: gym1.id, user_id: noBranch.userId, role: "staff", status: "active" },
      ])
      .select("id, user_id").throwOnError();

    const guByUser = new Map(guRows.map((r) => [r.user_id, r.id]));
    const {error: accessError} = await admin.from("user_branch_access").insert([
      { gym_user_id: guByUser.get(managerA.userId), branch_id: branchA.id },
      { gym_user_id: guByUser.get(staffA.userId), branch_id: branchA.id },
      { gym_user_id: guByUser.get(trainerA.userId), branch_id: branchA.id },
    ]);

    assert.ifError(accessError);
    const { data: memberA } = await admin
      .from("members")
      .insert({
        gym_id: gym1.id,
        branch_id: branchA.id,
        full_name: `${runTag}-MemberA`,
        phone: "+919800011122",
        status: "active",
      })
      .select("id")
      .single().throwOnError();

    const { data: memberB } = await admin
      .from("members")
      .insert({
        gym_id: gym1.id,
        branch_id: branchB.id,
        full_name: `${runTag}-MemberB`,
        phone: "+919800011123",
        status: "active",
      })
      .select("id")
      .single().throwOnError();

    const { data: expenseA } = await admin
      .from("expenses")
      .insert({
        gym_id: gym1.id,
        branch_id: branchA.id,
        category: "rent",
        amount: 1000,
        expense_date: "2026-12-17",
        payment_method: "cash",
        status: "recorded",
      })
      .select("id")
      .single().throwOnError();

    if (process.argv.includes("--final-a")) {
      const { verifyFinalA } = await import("./sec06-persistence.mjs");
      await verifyFinalA({admin, owner, partner, managerA, staffA, suspended, crossOwner,
        gymId:gym1.id, branchA:branchA.id, branchB:branchB.id, memberId:memberA.id, runTag});
    }
    const png = await makePngBuffer();

    console.log("[4/5] Running endpoint, role matrix, CAS, and direct bypass checks...");
    // 3. Endpoint & Role Matrix Tests
    // Anonymous upload -> 401
    const anonUp = await apiUpload(baseUrl, "", {
      category: "gym_logo",
      gymId: gym1.id,
      entityId: gym1.id,
      fileBuffer: png,
    });
    assert.equal(anonUp.status, 401, "Anonymous upload must return 401");

    // Oversized request (> 4.4 MB) -> 413
    const oversizedBuf = Buffer.alloc(4_700_000, 0x41);
    const overRes = await apiUpload(baseUrl, owner.cookieHeader, {
      category: "gym_logo",
      gymId: gym1.id,
      entityId: gym1.id,
      fileBuffer: oversizedBuf,
    });
    assert.equal(overRes.status, 413, "Oversized upload must return 413");

    // Invalid image (renamed SVG) -> 400
    const svgRes = await apiUpload(baseUrl, owner.cookieHeader, {
      category: "gym_logo",
      gymId: gym1.id,
      entityId: gym1.id,
      fileBuffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    });
    assert.equal(svgRes.status, 400, "Invalid SVG payload must return 400");

    // Owner gym logo upload + Partner denial
    const logoUp = await apiUpload(baseUrl, owner.cookieHeader, {
      category: "gym_logo",
      gymId: gym1.id,
      entityId: gym1.id,
      fileBuffer: png,
    });
    assert.equal(logoUp.status, 200, `Owner logo upload failed: ${JSON.stringify(logoUp.json)}`);

    const verifyLogo = await protectedObject("gym-assets", logoUp.json.path, "gyms", gym1.id, "logo_url");
    const partnerLogoDenial = await apiUpload(baseUrl, partner.cookieHeader, {
      category: "gym_logo",
      gymId: gym1.id,
      entityId: gym1.id,
      fileBuffer: png,
    });
    assert.equal(partnerLogoDenial.status, 403, "Partner must not modify gym logo");

    // Manager assigned vs unassigned branch member photo
    const mgrAUp = await apiUpload(baseUrl, managerA.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberA.id,
      fileBuffer: png,
    });
    assert.equal(mgrAUp.status, 200, "Manager assigned-branch photo upload must succeed");

    const verifyAvatar = await protectedObject("member-avatars", mgrAUp.json.path, "members", memberA.id, "avatar_url");
    const mgrBDenial = await apiUpload(baseUrl, managerA.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberB.id,
      fileBuffer: png,
    });
    assert.equal(mgrBDenial.status, 403, "Manager unassigned-branch photo upload must fail");

    // Trainer read (assigned vs unassigned) vs write/remove & unrestricted members RLS check
    const trainerRead = await apiSignedUrl(baseUrl, trainerA.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberA.id,
      path: mgrAUp.json.path,
    });
    assert.equal(trainerRead.status, 200, "Trainer assigned-branch photo read must succeed");

    const { data: trainerDirectSigned, error: trainerDirectSignedErr } =
      await trainerA.directClient.storage
        .from("member-avatars")
        .createSignedUrl(mgrAUp.json.path, 60);
    assert.ifError(trainerDirectSignedErr);
    assert.ok(trainerDirectSigned?.signedUrl, "Direct Storage signed URL for assigned trainer must succeed");

    const trainerReadUnassigned = await apiSignedUrl(baseUrl, trainerA.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberB.id,
    });
    assert.equal(trainerReadUnassigned.status, 403, "Trainer unassigned-branch photo read must fail");

    const { data: trainerMembersRows, error: trainerQueryError } = await trainerA.directClient
      .from("members")
      .select("id")
      .eq("gym_id", gym1.id);
    assert.ifError(trainerQueryError);
    assert.equal(
      trainerMembersRows.length,
      0,
      "Trainer must not have direct SELECT access to public.members"
    );

    const trainerWrite = await apiUpload(baseUrl, trainerA.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberA.id,
      fileBuffer: png,
      expectedPreviousPath: mgrAUp.json.path,
    });
    assert.equal(trainerWrite.status, 403, "Trainer member photo write must fail");

    const trainerRemove = await apiRemove(baseUrl, trainerA.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberA.id,
      expectedPath: mgrAUp.json.path,
    });
    assert.equal(trainerRemove.status, 403, "Trainer member photo remove must fail");

    // Suspended staff, no-branch staff, cross-gym denial
    const suspRes = await apiSignedUrl(baseUrl, suspended.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberA.id,
      path: mgrAUp.json.path,
    });
    assert.equal(suspRes.status, 403, "Suspended staff must be denied");

    const noBrRes = await apiUpload(baseUrl, noBranch.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberA.id,
      fileBuffer: png,
    });
    assert.equal(noBrRes.status, 403, "Staff without branch assignment must be denied");

    const crossRes = await apiSignedUrl(baseUrl, crossOwner.cookieHeader, {
      category: "gym_logo",
      gymId: gym1.id,
      entityId: gym1.id,
      path: logoUp.json.path,
    });
    assert.equal(crossRes.status, 403, "Cross-gym access must fail");

    async function protectedObject(bucket, objectPath, table, id, column) {
      async function snapshot() {
        const {data, error} = await admin.from(table).select(column).eq("id", id).single();
        assert.ifError(error);
        assert.equal(data[column], objectPath);
        const result = await admin.storage.from(bucket).download(objectPath);
        assert.ifError(result.error);
        const bytes = Buffer.from(await result.data.arrayBuffer());
        assert.ok(bytes.length > 0);
        return bytes;
      }
      const before = await snapshot();
      return async () => assert.ok(before.equals(await snapshot()), "Protected attachment changed");
    }

    // Expense receipt: Staff denied, Manager upload -> immutable
    const staffExpDenial = await apiUpload(baseUrl, staffA.cookieHeader, {
      category: "expense_receipt",
      gymId: gym1.id,
      entityId: expenseA.id,
      fileBuffer: png,
    });
    assert.equal(staffExpDenial.status, 403, "Staff expense receipt upload must fail");

    const mgrExpUp = await apiUpload(baseUrl, managerA.cookieHeader, {
      category: "expense_receipt",
      gymId: gym1.id,
      entityId: expenseA.id,
      fileBuffer: png,
    });
    assert.equal(mgrExpUp.status, 200, "Manager expense receipt upload must succeed");

    const verifyReceipt = await protectedObject("expense-receipts", mgrExpUp.json.path, "expenses", expenseA.id, "receipt_url");
    const expOverwrite = await apiUpload(baseUrl, owner.cookieHeader, {
      category: "expense_receipt",
      gymId: gym1.id,
      entityId: expenseA.id,
      fileBuffer: png,
    });
    assert.equal(expOverwrite.status, 403, "Expense receipt overwrite must be denied");

    const expRemove = await apiRemove(baseUrl, owner.cookieHeader, {
      category: "expense_receipt",
      gymId: gym1.id,
      entityId: expenseA.id,
      expectedPath: mgrExpUp.json.path,
    });
    assert.equal(expRemove.status, 403, "Expense receipt removal must be denied");

    // Own profile avatar vs another user's avatar
    const ownProfUp = await apiUpload(baseUrl, staffA.cookieHeader, {
      category: "profile_avatar",
      entityId: staffA.userId,
      fileBuffer: png,
    });
    assert.equal(ownProfUp.status, 200, "Own profile avatar upload must succeed");

    const verifyProfile = await protectedObject("profile-avatars", ownProfUp.json.path, "profiles", staffA.userId, "avatar_url");
    const otherProfDenial = await apiUpload(baseUrl, owner.cookieHeader, {
      category: "profile_avatar",
      entityId: staffA.userId,
      fileBuffer: png,
    });
    assert.equal(otherProfDenial.status, 403, "Admin modifying another user avatar must fail");

    // Concurrent CAS conflict check (stale expectedPreviousPath)
    const staleCas = await apiUpload(baseUrl, owner.cookieHeader, {
      category: "member_avatar",
      gymId: gym1.id,
      entityId: memberA.id,
      fileBuffer: png,
      expectedPreviousPath: null, // stale, since mgrAUp already set it
    });
    assert.equal(staleCas.status, 409, "Stale expectedPreviousPath must fail with 409 CAS conflict");

    // 4. Direct Storage API & DB Bypass Attempts
    for (const verify of [verifyLogo, verifyAvatar, verifyReceipt, verifyProfile]) await verify();
    const folder = gym1.id + "/" + memberA.id;
    const candidate = folder + "/" + randomUUID() + ".webp";
    createdStorageObjects.push({bucket: "member-avatars", path: candidate});
    const avatars = owner.directClient.storage.from("member-avatars");
    const webp = await sharp(png).negate().webp().toBuffer();

    await assertDirectStorageUploadDenied({
      directClient: owner.directClient,
      admin,
      bucket: "member-avatars",
      objectPath: candidate,
      buffer: webp,
      contentType: "image/webp",
      mode: "insert",
    });

    async function assertOnlyAvatar(expected) {
      const list = await admin.storage.from("member-avatars").list(folder);
      assert.ifError(list.error);
      assert.deepEqual(list.data.map(row => row.name), [expected.split("/").pop()]);
    }
    await assertOnlyAvatar(mgrAUp.json.path);

    await assertDirectStorageUploadDenied({
      directClient: owner.directClient,
      authorizedReadClient: owner.directClient,
      admin,
      bucket: "member-avatars",
      objectPath: mgrAUp.json.path,
      buffer: webp,
      contentType: "image/webp",
      mode: "replace",
      verifyDbReference: verifyAvatar,
    });

    await assertDirectStorageDeleteDenied({
      directClient: owner.directClient,
      authorizedReadClient: owner.directClient,
      admin,
      bucket: "member-avatars",
      objectPath: mgrAUp.json.path,
      verifyDbReference: verifyAvatar,
    });

    const {error: overwriteError} = await avatars.update(mgrAUp.json.path, webp, {contentType:"image/webp"});
    await verifyAvatar();
    assertStorageDenial(overwriteError);

    // Direct delete & replace denial on expense-receipts and gym-assets
    await assertDirectStorageDeleteDenied({
      directClient: owner.directClient,
      authorizedReadClient: managerA.directClient,
      admin,
      bucket: "expense-receipts",
      objectPath: mgrExpUp.json.path,
      verifyDbReference: verifyReceipt,
    });
    await assertDirectStorageUploadDenied({
      directClient: owner.directClient,
      authorizedReadClient: managerA.directClient,
      admin,
      bucket: "expense-receipts",
      objectPath: mgrExpUp.json.path,
      buffer: webp,
      contentType: "image/webp",
      mode: "replace",
      verifyDbReference: verifyReceipt,
    });
    await assertDirectStorageDeleteDenied({
      directClient: partner.directClient,
      authorizedReadClient: partner.directClient,
      admin,
      bucket: "gym-assets",
      objectPath: logoUp.json.path,
      verifyDbReference: verifyLogo,
    });

    const { data: unauthList, error: listError } = await crossOwner.directClient.storage
      .from("gym-assets")
      .list(`${gym1.id}/logos`);
    assert.ifError(listError);
    assert.equal(unauthList.length, 0, "Cross-gym Storage listing must return empty");

    const { data: changedRows, error: directDbErr } = await owner.directClient
      .from("members")
      .update({ avatar_url: `${gym1.id}/${memberA.id}/${randomUUID()}.webp` })
      .eq("id", memberA.id).select("id");
    if (directDbErr) assert.equal(directDbErr.code, "42501");
    else assert.deepEqual(changedRows, []);
    await verifyAvatar();

    const { error: nonexistentRpcErr } = await owner.directClient.rpc("set_member_avatar_v1", {
      p_gym_id: gym1.id,
      p_member_id: memberA.id,
      p_new_path: `${gym1.id}/${memberA.id}/${randomUUID()}.webp`,
      p_expected_previous_path: mgrAUp.json.path,
    });
    assert.equal(nonexistentRpcErr?.code,"22023");
    assert.match(nonexistentRpcErr.message,/does not exist in storage/i);
    await verifyAvatar();
    const claim = await admin.rpc("claim_storage_object_for_deletion_v1", {
      p_bucket_id:"member-avatars", p_object_path:mgrAUp.json.path, p_gym_id:gym1.id,
      p_entity_id:memberA.id, p_entity_type:"member_avatar", p_actor_id:owner.userId, p_reason:"test",
    });
    assert.ifError(claim.error);
    assert.equal(claim.data.claimed,false);
    assert.equal(claim.data.reason,"still_referenced");
    const replacement = {category:"member_avatar", gymId:gym1.id, entityId:memberA.id,
      fileBuffer:png, expectedPreviousPath:mgrAUp.json.path};
    const settled = await Promise.allSettled([owner, managerA].map(actor =>
      apiUpload(baseUrl,actor.cookieHeader,replacement)));
    const race = settled.map(result => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    const winner = race.find(r=>r.status===200).json.path;
    const verifyWinner = await protectedObject("member-avatars",winner,"members",memberA.id,"avatar_url");
    const staleRemoval = await apiRemove(baseUrl,owner.cookieHeader,{
      category:"member_avatar", gymId:gym1.id, entityId:memberA.id,expectedPath:mgrAUp.json.path
    });
    assert.equal(staleRemoval.status,409);
    await verifyWinner();
    await assertOnlyAvatar(winner);

    // Removal of non-financial image via /api/storage/remove
    const remLogo = await apiRemove(baseUrl, owner.cookieHeader, {
      category: "gym_logo",
      gymId: gym1.id,
      entityId: gym1.id,
      expectedPath: logoUp.json.path,
    });
    assert.equal(remLogo.status, 200, "Owner gym logo removal must succeed");

    const logo = await admin.from("gyms").select("logo_url").eq("id",gym1.id).single();
    assert.ifError(logo.error);
    assert.equal(logo.data.logo_url,null);
    const logos = await admin.storage.from("gym-assets").list(gym1.id+"/logos");
    assert.ifError(logos.error);
    assert.deepEqual(logos.data,[]);
    await verifyReceipt();
    },
  });
  monitor.detach();
  for (const [stage,error] of Object.entries({testError,cleanupError,shutdownError})) {
    if (error) report(stage,error);
  }
  if (monitor.interruptedSignal || testError || cleanupError || shutdownError) {
    process.exit(monitor.exitCode ?? 1);
  }
  console.log("[5/5] All checks, cleanup and shutdown passed.");
  process.exit(0);
}

function report(stage,error) {
  const message = String(error.stack || error.message || error)
    .replaceAll(SERVICE_KEY,"[redacted]").replaceAll(ANON_KEY,"[redacted]")
    .replace(/eyJ[\w.-]+|token=[^\s]+/gi,"[redacted]");
  console.error(stage,message);
}

run().catch((err) => {
  report("startup",err);
  process.exit(1);
});
