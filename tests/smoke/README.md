# GymApra smoke tests

Run in the V2 repository root using PowerShell. The existing Playwright dependency and Chromium are sufficient. Local checks were developed with Node 24. A free TCP port 3217 and the existing untracked `.env.staging.local` are required. Keep that file and all diagnostic artifacts private.

## Local checks

Install Chromium once if missing. The preflight verifies the real server and browser Supabase clients, exercises the local disabled-claim action and opens the login form. It needs no authenticated user or remote write.

```powershell
npx.cmd playwright install chromium
Remove-Item Env:GYMAPRA_SMOKE_APPROVED -ErrorAction SilentlyContinue
npm.cmd run test:smoke:check
npm.cmd run test:smoke -- --list --reporter=list
npm.cmd run typecheck
node node_modules/eslint/bin/eslint.js playwright.smoke.config.ts tests/smoke --max-warnings 0
```

## Recovery of the first interrupted staging run

The local check uses separate output so it preserves existing staging evidence. The recovery command has a fixed list of the ten owner UUIDs and matching smoke tags from the original failure reports. It does not search for other test users. The read-only check below contacts staging.

```powershell
npm.cmd run test:smoke:recover -- --check
```

Expect ten Auth users, ten accounts and ten profiles before first recovery. Investigate unexpected counts. A partially completed recovery can have fewer rows. The command verifies each surviving Auth record's ID, admin-controlled `app_metadata.smoke_run`, fixture email and ownership links. It refuses multiple accounts, attached gyms, staff or member links and orphaned data without an Auth identity. It checks all ten candidates before the first write and rechecks each before deletion.

Only after owner approval for cleanup, run this block. It verifies absence of all ten Auth users, profiles and accounts. The ordinary smoke approval switch cannot authorize cleanup of this batch.

```powershell
$env:GYMAPRA_SMOKE_CLEANUP_APPROVED = 'YES_FIRST_TEN'
try {
  npm.cmd run test:smoke:recover -- --apply
  if ($LASTEXITCODE -ne 0) { throw 'Recovery incomplete. Stop before rerunning tests.' }
} finally {
  Remove-Item Env:GYMAPRA_SMOKE_CLEANUP_APPROVED -ErrorAction SilentlyContinue
}
```

## Staging runs

Obtain explicit owner approval for the intended staging run before setting the switch. Each authenticated test uses a new browser context, a unique run tag and its own staging identities and workspace. The full suite has one local preflight and 17 authenticated tests. Playwright stops at the first failure, including a cleanup error. A passing test includes verified teardown. Tests left unrun are still pending.

For the first rerun, complete recovery above and obtain approval for the targeted tests and suite. Run the following from the repository root. Each command waits for its own cleanup checks. A nonzero exit prevents the next stage.

```powershell
$env:GYMAPRA_SMOKE_APPROVED = 'YES_STAGING_SMOKE'
try {
  npm.cmd run test:smoke -- --grep 'SMK-01 '
  if ($LASTEXITCODE -ne 0) { throw 'SMK-01 or its cleanup failed' }
  npm.cmd run test:smoke -- --grep 'SMK-07 '
  if ($LASTEXITCODE -ne 0) { throw 'SMK-07 or its cleanup failed' }
  npm.cmd run test:smoke
  if ($LASTEXITCODE -ne 0) { throw 'Smoke suite incomplete' }
} finally {
  Remove-Item Env:GYMAPRA_SMOKE_APPROVED -ErrorAction SilentlyContinue
}
```

For a single failed case, use this example after approval. Change the expression to the exact title from the list for individual SMK-11 roles. For a full visible run use `npm.cmd run test:smoke:headed` inside the same approval block instead.

```powershell
$env:GYMAPRA_SMOKE_APPROVED = 'YES_STAGING_SMOKE'
try {
  npm.cmd run test:smoke:headed -- --grep 'SMK-05 '
} finally {
  Remove-Item Env:GYMAPRA_SMOKE_APPROVED -ErrorAction SilentlyContinue
}
```

View evidence before starting another run, which can replace the previous report. Stop the local viewer with Ctrl+C before opening the next one.

```powershell
npm.cmd run test:smoke:report
$trace = Get-ChildItem .\smoke-artifacts\results -Recurse -Filter trace.zip | Select-Object -First 1
if ($trace) { npx.cmd playwright show-trace $trace.FullName }
```

## Isolation and evidence

- Only `https://qlnixtidydervmkldiyw.supabase.co` is allowed. The staging file needs `TEST_SUPABASE_URL`, matching JWT-format `TEST_SUPABASE_ANON_KEY` and `TEST_SUPABASE_SERVICE_ROLE_KEY`, and `CONFIRM_ISOLATED_TEST_PROJECT=YES_ISOLATED_TEST_DB`. The project, key roles and expiry are checked locally. Supabase validates signatures when contacted. Conflicting database and URL settings in the shell or staging file stop startup.
- A new loopback Next development server uses a disposable copy under `.next/smk-isolated`. It receives only explicit public staging settings and selected host variables. Project dotenv files and existing build output never enter this copy. The developer's `.env.local` stays untouched. Port conflicts abort. Both clients must match the allowlisted URL and public key fingerprint before fixture creation.
- Setup, independent database checks and cleanup use the service key in the test worker only. The browser logs in with verified fictional accounts. The disposable `/smoke-control` form submits original Next server actions with the browser's cookies for denied operations, disabled actions and replays. No test route is added to the application. The bulk UI test reads the returned action counts from the Next response because the success modal closes.
- The failure diagnostic interrupts reads of the test gym's payments only. It never returns invented balances. Normal tests use real data. Do not override reporters, tracing or worker settings. Traces retain action timing and stacks without HTTP bodies, DOM snapshots or source attachments. Screenshots mask credential and invitation fields. Authentication state is never saved. Do not share or commit artifacts.
- Teardown follows the new owner IDs to their accounts and gyms, deletes only those workspaces and checks dependent rows. Auth deletion checks a run-specific metadata tag and verifies the auth user and profile are gone. If interrupted by machine failure or forced process termination, automatic teardown cannot be guaranteed. Investigate cleanup failures using the reported run and fixture IDs before another run. Never truncate tables or reset the project.

## Coverage and interpretation

| ID | Browser operation and independent checks |
| --- | --- |
| SMK-01 | Verified login, owner setup, account, gym, branch, owner role and dashboard |
| SMK-02 | Create ₹1,000 for 30 days, rename, archive and retain a contract |
| SMK-03 | Three-step enrollment, ₹600 payment, receipt ID and ₹400 due |
| SMK-04 | Early renewal, current validity, adjacent future dates, receipt ID and separate balances |
| SMK-05 | ₹400 settlement, double click, same-key replay, ₹1 overpayment rejection and row count |
| SMK-06 | Staff renewal and attendance, current eligibility and duplicate check-in |
| SMK-07 | Manager creates ₹500, changes to ₹550 and voids it. Verify retained row, expense overview, financial report and unaffected dashboard revenue |
| SMK-08 | Two eligible members, assigned, skipped, duplicate and failed counts, repeated selection without new rows |
| SMK-09 | Staff link, verified matching test identity, accepted invitation, profile, role, branch and denied second branch |
| SMK-10 | Partner dashboard reconciled to member, payment, membership, attendance and expense data, including unknown import history |
| SMK-10b | Interrupted payment reads must warn and withhold unsupported financial totals |
| SMK-11 | Five independent cases covering staff, trainer, unassigned manager, suspended staff and foreign owner, with persisted mutation checks |
| SMK-12 | Disabled portal invite, claim and UPI submission, then authorized staff UPI collection |
| OWN-01..05 | Single-branch owner acceptance (`tests/smoke/owner-single-branch.spec.ts`): workspace/plan, enroll/partial/follow-up/receipt, assign/renew/attendance, expense/dashboard/reports, Quick Migration (unknown opening dues) & settings |

See [OWNER-ACCEPTANCE-CHECKLIST.md](OWNER-ACCEPTANCE-CHECKLIST.md) for manual email verification, password recovery, mobile responsiveness, and WhatsApp checks.

The dashboard has no expense KPI. Use the expense overview and financial report for those totals. Phone-only staff invites currently derive a placeholder email ending in `@wa.invite`. SMK-09 deliberately uses a matching verified synthetic account. A pass does not establish that a real recipient can accept with their normal email. Email verification delivery, WhatsApp sharing and production behavior are outside this suite. SMK-10b is a release assertion and should fail if the dashboard presents a zero or calculated dues after losing payment data.
