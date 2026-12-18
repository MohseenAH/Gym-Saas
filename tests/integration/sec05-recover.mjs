/**
 * Guarded, run-specific recovery script for interrupted SEC-05 staging runs.
 * Never deletes storage buckets or records lacking explicit runTag ownership markers.
 *
 * Usage:
 *   cd v2
 *   node --env-file=.env.staging.local tests/integration/sec05-recover.mjs --run=sec05-8cecd73c --check
 *   $env:GYMAPRA_SEC05_RECOVERY_APPROVED="YES_RECOVER_SEC05_8CECD73C"
 *   node --env-file=.env.staging.local tests/integration/sec05-recover.mjs --run=sec05-8cecd73c --apply
 */
import {
  createStagingAdminClient,
  recoverSec05Run,
  verifyStagingEnvironment,
} from "./sec05-storage-cleanup.mjs";

async function main() {
  const args = process.argv.slice(2);
  const runArg = args.find((a) => a.startsWith("--run="));
  const mode = args.includes("--apply") ? "apply" : args.includes("--check") ? "check" : null;

  if (!runArg || !mode) {
    throw new Error("Specify --run=sec05-<8hex> and either --check or --apply");
  }

  const runTag = runArg.slice("--run=".length);
  const expectedApproval = `YES_RECOVER_${runTag.toUpperCase().replace(/-/g, "_")}`;

  if (mode === "apply" && process.env.GYMAPRA_SEC05_RECOVERY_APPROVED !== expectedApproval) {
    throw new Error(
      `Separate owner approval required: set GYMAPRA_SEC05_RECOVERY_APPROVED=${expectedApproval}`
    );
  }

  const { supabaseUrl, serviceKey } = verifyStagingEnvironment(process.env);
  const admin = createStagingAdminClient(supabaseUrl, serviceKey);
  const summary = await recoverSec05Run({
    admin,
    runTag,
    apply: mode === "apply",
  });

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
