import {
  APPROVED_STAGING_ORIGIN,
  E2E_LOCAL_ORIGIN,
  assertStagingEnvironment,
} from "../helpers/staging-env.mjs";
import { startIsolatedNextServer } from "../helpers/isolated-next-server.mjs";

export const e2eRuntime = ".next/e2e-isolated";
export const e2eFailureLog = `${e2eRuntime}/smoke-failures`;
export const e2eFaultFile = `${e2eRuntime}/payment-read-fault`;

export default async function setup() {
  const offline = process.env.GYMAPRA_E2E_OFFLINE === "1";
  const { app, anon } = assertStagingEnvironment({
    localOrigin: E2E_LOCAL_ORIGIN,
    requireServiceKey: false,
    ...(offline
      ? {}
      : {
          approvalEnv: "GYMAPRA_E2E_APPROVED",
          expectedApproval: "YES_STAGING_E2E",
        }),
  });

  return startIsolatedNextServer({
    runtimeDir: e2eRuntime,
    port: 3218,
    localOrigin: E2E_LOCAL_ORIGIN,
    stagingOrigin: APPROVED_STAGING_ORIGIN,
    appEnv: app,
    anonKey: anon,
    offline: offline || process.env.GYMAPRA_E2E_APPROVED !== "YES_STAGING_E2E",
    includeSmokeControl: false,
    failureLogPath: e2eFailureLog,
    extraFiles: [e2eFaultFile],
  });
}
