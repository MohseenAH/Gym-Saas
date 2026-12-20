import { recoverFinalB } from "./final-b-cleanup.mjs";
import { verifyStagingEnvironment, createStagingAdminClient } from "./sec05-storage-cleanup.mjs";

const [marker, mode = "--check", ...extra] = process.argv.slice(2);
if (!marker?.startsWith("--run=") || !["--apply", "--check"].includes(mode) || extra.length) {
  throw new Error("Expected --run=final-b-UUID [--check|--apply]");
}
const run = marker.slice(6);
const { supabaseUrl, serviceKey } = verifyStagingEnvironment();
const admin = createStagingAdminClient(supabaseUrl, serviceKey);
const watchdog = setTimeout(() => {
  console.error("FINAL-B recovery timed out. Inspect before retrying.");
  process.exit(1);
}, 180000);
try {
  const summary = await recoverFinalB(admin, run, {
    apply: mode === "--apply", approval: process.env.GYMAPRA_FINAL_B_CLEANUP_APPROVED,
  });
  console.log(mode, run, summary);
} catch (error) {
  console.error("FINAL-B recovery refused or incomplete", error.name, "Check approval, ownership and remaining fixtures.");
  process.exitCode = 1;
} finally {
  clearTimeout(watchdog);
}
