import { cpSync, existsSync, rmSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fork } from "node:child_process";
import { environment, hostEnvironment, runtime, local, staging } from "./environment.mjs";

export default async function setup() {
  const { app, anon } = environment();
  const dir = resolve(runtime);
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).some(name => name.startsWith(".env"))) throw Error("Unexpected smoke dotenv file");
  // Fresh source snapshot, never serve the developer's build or load its dotenv files.
  const run = dir + "/run-" + crypto.randomUUID();
  mkdirSync(run);
  for (const file of ["app", "lib", "components", "public", "styles", "tsconfig.json",
    "next.config.ts", "postcss.config.mjs", "proxy.ts", "package.json"]) {
    cpSync(file, run + "/" + file, { recursive: true, filter: source => !/(^|[\\/])\.env/.test(source) });
  }
  const probe = run + "/app/smoke-control";
  mkdirSync(probe);
  for (const file of ["page.tsx", "control.tsx"]) {
    const template = readFileSync("tests/smoke/" + file + ".txt", "utf8");
    writeFileSync(probe + "/" + file, template.replaceAll("STAGING_ORIGIN", staging)
      .replaceAll("STAGING_HASH", (await import("node:crypto")).createHash("sha256").update(anon).digest("hex")));
  }
  const env = { ...hostEnvironment(), ...app, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1",
    SMOKE_BACKEND: staging, SMOKE_LOCAL: local, SMOKE_DIR: dir,
    SMOKE_OFFLINE: process.env.GYMAPRA_SMOKE_APPROVED === "YES_STAGING_SMOKE" ? "0" : "1",
    NODE_OPTIONS: '--require="' + resolve("tests/smoke/network.cjs").replaceAll("\\", "/") + '"' };
  if (existsSync(run + "/.env.local")) throw Error("Unexpected environment file");
  const child = fork(resolve("tests/smoke/next.mjs"), [], {
    cwd: run, env, windowsHide: true, execArgv: [], stdio: ["ignore","ignore","ignore","ipc"],
  });
  async function stop() {
    if (child.exitCode === null && !child.signalCode) {
      const exit = new Promise(resolveExit => child.once("exit", resolveExit));
      child.kill();
      await exit;
    }
    if (dirname(resolve(run)) === dir && run.startsWith(dir + "/run-")) {
      rmSync(run, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  try {
    await new Promise((ready, reject) => {
      const timer = setTimeout(() => reject(Error("Smoke server startup timed out")), 120000);
      child.on("message", message => {
        if (message === "ready") { clearTimeout(timer); ready(); }
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(Error("Smoke server refused startup. Verify port 3217 is free and Next.js dependencies are installed."));
      });
    });
    writeFileSync(dir + "/smoke-failures", "");
    writeFileSync(dir + "/payment-read-fault", "");
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
