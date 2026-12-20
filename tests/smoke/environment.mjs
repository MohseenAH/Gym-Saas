import {
  APPROVED_STAGING_ORIGIN,
  SMOKE_LOCAL_ORIGIN,
  assertStagingEnvironment,
  buildSafeHostEnvironment,
  loadStagingEnvFile,
} from "../helpers/staging-env.mjs";

export const staging = APPROVED_STAGING_ORIGIN;
export const local = SMOKE_LOCAL_ORIGIN;
export const runtime = ".next/smk-isolated";
export const failureLog = runtime + "/smoke-failures";
export const faultFile = runtime + "/payment-read-fault";

// Neither Chromium nor the Next process inherits credentials from the launching shell.
export function hostEnvironment() {
  return buildSafeHostEnvironment(process.env);
}

export function environment(
  vars = process.env,
  file = loadStagingEnvFile() ?? {},
) {
  const { app, anonKey: anon, serviceKey: service } = assertStagingEnvironment({
    vars,
    stagingFile: file,
    localOrigin: local,
    requireServiceKey: true,
  });
  return { app, anon, service };
}
