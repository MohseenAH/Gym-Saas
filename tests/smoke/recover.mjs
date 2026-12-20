import { recoverOwners, recoverSmokeRun, stagingAdmin, validateSmokeRunTag } from "./cleanup.mjs";

// Fixed owner UUIDs and run tags from the first interrupted SMK execution.
// Never enumerate Auth users or select candidates by email pattern.
const roster = [
  ["3aec3fa4-a115-45c8-9c88-9c162c0da2f2", "5aaadafe-6d8"], // SMK-01
  ["1d162be2-cf86-4c15-aba0-e4be5c30b2ae", "7e22130a-2ce"], // SMK-02
  ["8ee5a2ea-adac-48b4-a707-55f3008b9f68", "d098741b-29f"], // SMK-03
  ["3ffd2a81-b382-4651-9eff-3272f73f4d7b", "06b0f470-0c1"], // SMK-04
  ["f2e610ca-4458-4424-8dfa-981fdb2c463b", "aca1ebbe-78f"], // SMK-05
  ["178cff24-d48a-4a00-a68e-f02fb7661a28", "b2ffcd77-daa"], // SMK-06
  ["c3aed3ea-29da-4b86-8c29-0b3c4d88df7c", "8684d584-b60"], // SMK-07
  ["26181d1d-3626-44f2-8959-fb923d3cd928", "00cf2a55-318"], // SMK-08
  ["e620f33b-0997-4b75-b8ca-21ffd9b05bce", "dc4cf529-c27"], // SMK-09
  ["7b0a5cd4-5d8a-4c30-bb99-3174051ac5e9", "a8a3620c-85a"], // SMK-10
];

function parseCliArgs(args) {
  let runTag = null;
  let mode = null;
  for (const arg of args) {
    if (arg.startsWith("--run=")) {
      if (runTag !== null) throw Error("Duplicate --run argument");
      runTag = arg.slice("--run=".length);
    } else if (arg === "--check" || arg === "--apply") {
      if (mode !== null) throw Error("Specify either --check or --apply, not both");
      mode = arg;
    } else {
      throw Error("Unsupported argument: " + arg);
    }
  }
  return { runTag, mode };
}

async function main() {
  const { runTag, mode } = parseCliArgs(process.argv.slice(2));

  if (runTag !== null) {
    const validatedTag = validateSmokeRunTag(runTag);
    const apply = mode === "--apply";
    const expectedApproval = "YES_RECOVER_SMOKE_" + validatedTag.toUpperCase().replace(/-/g, "_");
    if (apply && process.env.GYMAPRA_SMOKE_CLEANUP_APPROVED !== expectedApproval) {
      throw Error("Separate owner approval required: set GYMAPRA_SMOKE_CLEANUP_APPROVED=" + expectedApproval);
    }
    const summary = await recoverSmokeRun(stagingAdmin(), validatedTag, { apply });
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (!mode) throw Error("Specify --run=<smoke_tag> [--check|--apply] or --check / --apply");
  const apply = mode === "--apply";
  if (apply && process.env.GYMAPRA_SMOKE_CLEANUP_APPROVED !== "YES_FIRST_TEN")
    throw Error("Separate owner approval required for staging cleanup");
  if (new Set(roster.map(([id]) => id)).size !== 10 || new Set(roster.map(([, tag]) => tag)).size !== 10 || roster.length !== 10)
    throw Error("Invalid recovery roster");
  const counts = await recoverOwners(stagingAdmin(), roster, apply);
  console.log("Verified before cleanup", counts);
  if (apply) console.log("All ten owner IDs verified clear of accounts, profiles and auth users.");
  else console.log("Read-only check completed. No changes made.");
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
