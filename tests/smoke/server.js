import { environment, failureLog, faultFile, local, runtime, staging } from "./environment.mjs";
import { startIsolatedNextServer } from "../helpers/isolated-next-server.mjs";

export default async function setup() {
  const { app, anon } = environment();
  return startIsolatedNextServer({
    runtimeDir: runtime,
    port: 3217,
    localOrigin: local,
    stagingOrigin: staging,
    appEnv: { ...app, GYMAPRA_SMOKE_POOL: "1" },
    anonKey: anon,
    offline: process.env.GYMAPRA_SMOKE_APPROVED !== "YES_STAGING_SMOKE",
    includeSmokeControl: true,
    failureLogPath: failureLog,
    extraFiles: [faultFile],
  });
}
