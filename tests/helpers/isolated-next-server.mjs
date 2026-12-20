import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { buildSafeHostEnvironment } from "./staging-env.mjs";

const ALLOWED_SOURCE_PATHS = [
  "app",
  "lib",
  "components",
  "public",
  "styles",
  "tsconfig.json",
  "next.config.ts",
  "postcss.config.mjs",
  "proxy.ts",
  "package.json",
];

/**
 * Verifies a loopback TCP port is currently free (no pre-existing server reuse).
 * @param {number} port
 * @param {string} [host]
 */
export async function assertPortAvailable(port, host = "127.0.0.1") {
  await new Promise((resolveFree, rejectBusy) => {
    const tester = createServer();
    tester.once("error", () => {
      rejectBusy(
        new Error(
          `Refusing to start isolated Next server: ${host}:${port} is already occupied (server reuse disabled).`
        )
      );
    });
    tester.once("listening", () => {
      tester.close(() => resolveFree());
    });
    tester.listen(port, host);
  });
}

/**
 * Copies an allowlisted, dotenv-free workspace snapshot and boots Next.js on a dedicated
 * loopback port with staging-only env variables and network isolation.
 */
export async function startIsolatedNextServer({
  runtimeDir,
  port,
  localOrigin,
  stagingOrigin,
  appEnv,
  anonKey,
  offline = true,
  includeSmokeControl = false,
  failureLogPath,
  extraFiles = [],
}) {
  const dir = resolve(runtimeDir);
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).some((name) => name.startsWith(".env"))) {
    throw new Error("Unexpected dotenv file in isolated runtime directory.");
  }

  await assertPortAvailable(port, "127.0.0.1");

  const run = join(dir, `run-${randomUUID()}`);
  mkdirSync(run);

  for (const file of ALLOWED_SOURCE_PATHS) {
    cpSync(file, `${run}/${file}`, {
      recursive: true,
      filter: (source) => !/(^|[\\/])\.env/.test(source),
    });
  }

  if (includeSmokeControl) {
    const probeDir = `${run}/app/smoke-control`;
    mkdirSync(probeDir);
    const anonHash = createHash("sha256").update(anonKey).digest("hex");
    for (const file of ["page.tsx", "control.tsx"]) {
      const template = readFileSync(`tests/smoke/${file}.txt`, "utf8");
      writeFileSync(
        `${probeDir}/${file}`,
        template.replaceAll("STAGING_ORIGIN", stagingOrigin).replaceAll("STAGING_HASH", anonHash)
      );
    }
  }

  const probeNonce = randomUUID();
  writeFileSync(`${run}/public/__qa_isolated_probe.txt`, probeNonce);

  for (const name of [".env", ".env.local", ".env.production", ".env.development"]) {
    if (existsSync(`${run}/${name}`)) {
      throw new Error(`Unexpected environment file ${name} in isolated snapshot.`);
    }
  }

  const childEnv = {
    ...buildSafeHostEnvironment(process.env),
    ...appEnv,
    NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1",
    ISOLATED_PORT: String(port),
    SMOKE_BACKEND: stagingOrigin,
    SMOKE_LOCAL: localOrigin,
    SMOKE_DIR: dir,
    SMOKE_OFFLINE: offline ? "1" : "0",
    NODE_OPTIONS: `--require="${resolve("tests/smoke/network.cjs").replaceAll("\\", "/")}"`,
  };

  if (failureLogPath) {
    writeFileSync(failureLogPath, "");
  }
  for (const pathToClear of extraFiles) {
    writeFileSync(pathToClear, "");
  }

  const child = fork(resolve("tests/smoke/next.mjs"), [], {
    cwd: run,
    env: childEnv,
    windowsHide: true,
    execArgv: [],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });

  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    if (child.exitCode === null && !child.signalCode) {
      const exit = new Promise((resolveExit) => child.once("exit", resolveExit));
      child.kill();
      await Promise.race([exit, new Promise((r) => setTimeout(r, 5000))]);
    }
    if (dirname(resolve(run)) === dir && resolve(run).startsWith(dir + (process.platform === "win32" ? "\\" : "/") + "run-")) {
      rmSync(run, { recursive: true, force: true, maxRetries: 5 });
    }
  }

  function onSignal() {
    void stop().finally(() => process.exit(130));
  }
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    await new Promise((ready, reject) => {
      const timer = setTimeout(() => reject(new Error("Isolated Next server startup timed out")), 120_000);
      child.on("message", (message) => {
        if (message === "ready") {
          clearTimeout(timer);
          ready();
        }
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(
          new Error(
            `Isolated Next server refused startup on 127.0.0.1:${port}. Ensure port ${port} is free and Next dependencies are installed.`
          )
        );
      });
    });

    // Verify responding server identity matches our disposable snapshot nonce.
    const probeRes = await fetch(`${localOrigin}/__qa_isolated_probe.txt`, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (!probeRes.ok || (await probeRes.text()) !== probeNonce) {
      throw new Error(`Unexpected server identity responded on ${localOrigin}.`);
    }

    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
