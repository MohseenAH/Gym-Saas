# P1 hosted authorization verification

Hosted verification passed for final-b-213994c1-8c24-49ff-80e7-79f5f35d80fe. Independent cleanup returned six zero counts. For future approved execution run from the repository root in a clean PowerShell session with Node 24.14 and the installed dependencies. This creates and removes staging fixtures.

QA-01 reads `.env.staging.local` directly. Use `TEST_SUPABASE_URL=https://qlnixtidydervmkldiyw.supabase.co`, the matching `TEST_SUPABASE_ANON_KEY` and `TEST_SUPABASE_SERVICE_ROLE_KEY` JWTs, and `CONFIRM_ISOLATED_TEST_PROJECT=YES_ISOLATED_TEST_DB`. Clear conflicting shell configuration before starting. No Next.js server or browser is needed.

```powershell
$env:GYMAPRA_HOSTED_TEST_APPROVED = 'YES_STAGING_HOSTED_TESTS'
try {
  node .\tests\integration\final-sec-p1-hosted.mjs --run-p1
  if ($LASTEXITCODE -ne 0) { throw 'P1 verification or cleanup failed' }
} finally {
  Remove-Item Env:GYMAPRA_HOSTED_TEST_APPROVED -ErrorAction SilentlyContinue
}
```

Require exit 0, `P1 cleanup verified` and `PASS P1 hosted authorization and cleanup` for the same marker. Keep the marker. Five separate Auth sessions exercise two gyms and a North-to-South transfer. Only fixture preparation, independent persistence checks and cleanup use service credentials.

- Anonymous and signed-in callers must get 404/PGRST202 for the missing public predicate and 406/PGRST106 for its private schema. The real membership must remain accessible through authorized RLS. Other missing RPCs fail the run.
- A North manager and South staff member see only their branch's payment details. The South summary must show ₹1,000 agreed, ₹700 collected and ₹300 due. The North manager and foreign owner cannot collect in South.
- The same active session transitions to inactive receipt-only access and then suspended denial. A suspended member who independently owns the gym retains owner access. Cross-gym calls require 403/42501 and scoped direct reads require empty results.

## Interrupted run

The runner uses the existing FINAL-B marker format and Auth metadata for recoverability. Normal teardown checks ownership, dependent records, profiles and Auth, plus explicit membership, payment, attendance and follow-up checks. A timeout or missing completion line requires investigation. Once the process stops, inspect the exact marker under separate staging authorization.

```powershell
$run = Read-Host 'Exact final-b-UUID from the P1 log'
node --env-file=.env.staging.local .\tests\integration\final-b-recover.mjs "--run=$run" --check
if ($LASTEXITCODE -ne 0) { throw 'Recovery inspection failed' }
```

Only after confirming the inventory and obtaining explicit deletion approval for that marker, run the following in the same session. Recovery verifies its own inventory. It cannot establish a P1 test pass.

```powershell
$env:GYMAPRA_FINAL_B_CLEANUP_APPROVED = $run
try {
  node --env-file=.env.staging.local .\tests\integration\final-b-recover.mjs "--run=$run" --apply
  if ($LASTEXITCODE -ne 0) { throw 'Recovery incomplete' }
} finally {
  Remove-Item Env:GYMAPRA_FINAL_B_CLEANUP_APPROVED -ErrorAction SilentlyContinue
}
```

## SEC-03/04 compatibility after QA-01-R1

The shared harness now calls onboarding through both signed-in owners with Main Branch and a null pilot code. Its staff setup uses the guarded administrator client for gym_users and user_branch_access. The returned fixture identifiers and authenticated workflow assertions are retained. See the REL-01 runbook for post-P2 checks.
