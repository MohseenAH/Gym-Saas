# REL-01 controlled backend release

**READY FOR CONTROLLED STAGING ACCEPTANCE** on the working tree based on `dae1c997062aa86bf43627383348913332b9b2c3`. See the REL-03 execution entry for the current founder gate. Production promotion requires separate evidence and approval. QA-02 owns the founder browser workflow and manual acceptance. No Gemini helper review result was supplied for this pass.

## Evidence and disposition

| Area | Release evidence and decision |
| --- | --- |
| Historical staging evidence | FINAL-A `sec05-864d80de`, 5/5 phases and 22/22 cleanup categories empty. FINAL-B `final-b-3c5dd6ea-f2ef-4b75-8ce6-9628029166ae`, 7/7 SQL, 5/5 phases and 20/20 cleanup categories empty. The REL-03 hosted P1 suite and independent cleanup passed. |
| P1 | QA-01 checks exact staging origin, config conflicts and JWT role/ref/expiry before setup. The gateway authenticates the credentials. Fetch rejects redirects and other origins. Five verified Auth identities, two independent owners, one transferred contract. Tests require actual attendance, membership and ledger rows, exact branch payment details, an 18-column summary and ₹300 remaining. Same JWT before/after suspension, inactive receipt-only projection, suspended multi-role owner, foreign tenant and private-schema denials. Both anonymous previews now exercise the expected live RPC response. |
| Cleanup | The suite logs its unique marker before creating fixtures. FINAL-B recovery rediscovers server-controlled Auth metadata, validates account owners, exact gym names and branch assignments, deletes dependencies, verifies profiles and Auth removal, then checks the marker again. P1 additionally checks memberships, payments, attendance and follow-ups. Test and teardown errors both fail the process. A hard timeout or lost process requires marker-specific inspection. Use P1-HOSTED.md for dry run and authorized recovery. |
| P2-A | Both legacy constructors lose authenticated execution. Canonical onboarding retains its definer call chain and service grants remain. Queue CRUD survives removal of TRUNCATE, REFERENCES, TRIGGER and MAINTAIN. Five policy-free tables remain protected. Both invitation preview names remain supported. QA-01-R1 has transitioned both SEC-03/04 onboarding fixtures and both staff setup writes. |
| P2-B | Independent option after P1. 10 predicates move under their existing OIDs. Manifest checks 35 signatures and body hashes. The rewrite uses catalog definitions retaining volatility, owner, definer/invoker mode, search path and ACL. The migration checks policy links, effective role privileges and visible schema settings. Local inverse/replay and both orders passed. External Data API schema exposure and deployed consumers still require confirmation. |
| P2-B launch decision | Defer for founder acceptance. The existing predicates return scoped Booleans, the caller-ID predicates bind to the session, and the reviewed evidence identified unnecessary direct exposure without a demonstrated cross-tenant authorization bypass. Retain the exception for the ten signatures, track external consumers and schedule an independent deployment. Reopen immediately if hosted scope tests or the independent review demonstrate disclosure. |
| Critical/high | P1 hosted isolation and independent cleanup passed. Production schema reconciliation and controlled preview verification remain open. |
| Medium | Two owner-grace policy assertions conflict with installed behavior. P2-B exposes a medium hardening opportunity. Founder UI scope alone permits authorized owners to use multi-branch and staff APIs. Confirm the operating model before public access. |
| Low | Invitation alias compatibility and 24 lint warnings. Manual signup/recovery delivery is a release gate wherever those flows are offered. |

## Controlled launch boundaries

- Tenant and workspace authorization derive from the signed-in identity, account ownership, active staff roles and branch assignments. P1 separates member-status privileges from independent staff/owner rights. Verify through signed-in APIs even when navigation hides a route.
- SEC-03/04 owns assignment, early renewal, payment posting/verification, deterministic retry keys, serialization and partial-payment balances. Preserve the current eligible contract when stacking the next one. Imported opening balances can be unknown. New contracts on imported members follow agreed pricing. Pending payments do not settle a verified balance. Preserve transaction histories. Use the existing pending-payment verification/rejection, reasoned membership adjustments and expense void procedures. Escalate corrections to already-posted money for reconciliation.
- SEC-02/FINAL-A enforce unique daily attendance, atomic check-in, scoped undo and authorized reasoned overrides. Expense receipts stay immutable. The four private Storage buckets use scoped access, attachment references, conditional replacement/removal and orphan processing. Check object contents and attachment references during the FINAL-A regression.
- FINAL-B provisions one owner account transactionally and applies a server-side 14-day Starter trial. Owner JWTs cannot administer tier or expiry. Service-role subscription operations require trusted operations staff and an external record of the human operator. The supplied operator UUID is an attribution field. Caps remain unset and expiry lockout is deferred. The owner-operated single-branch target is operational scope. Obtain owner sign-off on this distinction or hold broader customer onboarding.
- Member invitation/claim and member UPI submission are deferred at the backend. SEC-03/04 test 17 checks enrollment cannot create claim links, member claim EXECUTE is denied, and member payment inserts are rejected. Authorized staff UPI recording, staff invitations, valid member receipt access and existing attendance paths remain operational. The branch count, invitations, QR paths and portal presence in the application are separate from founder navigation choices.

## Sequential staging commands

From the repository root, use Node 24.14 and the isolated staging configuration described in `../final-sec/P1-HOSTED.md`. Authorize each fixture suite and its cleanup for project `qlnixtidydervmkldiyw`. Coordinate an exclusive staging fixture window with QA-02. Run each block to completion, retain its output and independent cleanup evidence, then continue. At any exception, finish recovery before the next fixture suite.

```powershell
function Invoke-ReleaseNode {
  & node @args
  if ($LASTEXITCODE -ne 0) { throw "Release check failed ($LASTEXITCODE)" }
}
$env:GYMAPRA_HOSTED_TEST_APPROVED = 'YES_STAGING_HOSTED_TESTS'
try { Invoke-ReleaseNode tests/integration/final-sec-p1-hosted.mjs --run-p1 }
finally { Remove-Item Env:GYMAPRA_HOSTED_TEST_APPROVED }
```

Require exit 0 and both P1 cleanup/PASS messages with the same marker. Independently inspect that marker using the P1 recovery `--check` command and require zero users, accounts, gyms, branches, staff and grants. Capture baseline and post-run aggregate counts for Auth, public fixture tables and Storage in a quiet staging window. Investigate differences with run-specific identifiers. For other suites, retain the run marker or created fixture identifiers and use their cleanup evidence plus independent before/after counts. Never delete by a global count or timestamp.

For the SQL checks, use a *separately authorized* fresh staging SQL session with catalog and full row visibility. The following PowerShell function uses the direct staging host, certificate verification and an interactive password prompt. Configure libpq's trusted CA locally. Alternatively execute the exact file in the verified staging SQL Editor. Inspect every result set before advancing. A successful psql exit alone does not validate returned booleans.

```powershell
function Invoke-StagingSqlFile([string]$File) {
  & psql -X -W -v ON_ERROR_STOP=1 -d 'host=db.qlnixtidydervmkldiyw.supabase.co dbname=postgres user=postgres sslmode=verify-full' -f $File
  if ($LASTEXITCODE -ne 0) { throw "Staging SQL failed for $File" }
}
Invoke-StagingSqlFile supabase/proposals/rel-01/invariants_readonly.sql
Invoke-StagingSqlFile supabase/proposals/final-sec/20261218000006_final_sec_p1_verify_readonly.sql
```

Require five invariant rows and zero violations. Record examined counts including zeros. This checks all visible populations under row_security=off, so filtering raises an error. An empty population establishes only empty-state consistency. The starter-owner check uses the account owner fallback and rejects a conflicting active gym owner. Inspect P1 projections, private schema, grants and signatures against the P1 postflight instructions.

```powershell
$env:GYMAPRA_SEC03_04_APPROVED = 'YES_STAGING_SEC03_04'
try { Invoke-ReleaseNode --env-file=.env.staging.local tests/integration/sec03-sec04-db-verification.mjs }
finally { Remove-Item Env:GYMAPRA_SEC03_04_APPROVED }

$env:GYMAPRA_SEC05_APPROVED = 'YES_STAGING_STORAGE'
try { Invoke-ReleaseNode --env-file=.env.staging.local tests/integration/sec05-storage-staging.mjs --final-a }
finally { Remove-Item Env:GYMAPRA_SEC05_APPROVED }

$env:GYMAPRA_FINAL_B_APPROVED = 'YES_FINAL_B_STAGING'
try { Invoke-ReleaseNode --env-file=.env.staging.local tests/integration/final-b-staging.mjs }
finally { Remove-Item Env:GYMAPRA_FINAL_B_APPROVED }
```

Require all 21 SEC-03/04 cases, including concurrent collections/approvals, payload conflicts, Quick Migration, rollback, stacked renewals and attendance, then all FINAL-A and FINAL-B phases. Independent recovery inspection for a successful FINAL-B run uses `node --env-file=.env.staging.local tests/integration/final-b-recover.mjs "--run=$run" --check` with its actual marker.

**REL-03 standalone suites.** Invariants now use count-checked paginated service reads. Invitation checks require the precise anonymous result and real recipient replay. Quick Migration checks known and unknown imported balances, two concurrent authenticated collections, rejected direct owner insert, unique-key SQLSTATE 23505 and retry identity. Both fixture suites now use Auth metadata recovery. Attendance checks the actual manual check-in signature, history, privileges, duplicate check-in and undo. The installed RPC admits a reasoned owner grace check-in on an active member with only a frozen contract or no contract. Disposable PostgreSQL persisted one override in each case. Ordinary check-in denied both. Both original denial requirements remain explicit acceptance tests pending an owner policy decision. Quarantined browser cases earn zero passes.

After separate approval run each independent integration file sequentially, including the attendance cases when the decision is resolved.

```powershell
$env:GYMAPRA_HOSTED_TEST_APPROVED = 'YES_STAGING_HOSTED_TESTS'
try {
  foreach ($spec in 'database-invariants.test.ts','phase-2-invitations.test.ts','quick-migration.isolated.test.ts','attendance-security-and-rpcs.isolated.test.ts') {
    & node_modules/.bin/vitest.cmd run "tests/integration/$spec" --maxWorkers=1
    if ($LASTEXITCODE -ne 0) { throw "Review $spec and cleanup before continuing" }
  }
} finally { Remove-Item Env:GYMAPRA_HOSTED_TEST_APPROVED }
```

**P2-A** requires a separate SQL approval, matched pre-change catalog, supported PostgreSQL 17+, backup, external constructor compatibility decision, and confirmed private-schema exclusion in the actual Data API settings. After applying the candidate, inspect 6, 8 and 5 verification rows, all true. Then authorize the fixture check below and repeat the three preceding suites sequentially. Reuse the canonical-owner and cleanup controls.

```powershell
$p2 = 'supabase/proposals/final-sec/p2'
Invoke-StagingSqlFile "$p2/20261218000007_final_sec_p2a.sql"
Invoke-StagingSqlFile "$p2/20261218000008_final_sec_p2a_verify_readonly.sql"
# After reading all postflight results and authorizing fixtures
$env:GYMAPRA_HOSTED_TEST_APPROVED = 'YES_STAGING_HOSTED_TESTS'
try { Invoke-ReleaseNode tests/integration/final-sec-p1-hosted.mjs --after-p2a }
finally { Remove-Item Env:GYMAPRA_HOSTED_TEST_APPROVED }
```

**P2-B** can use an independent change window once external predicate consumers, compatibility and inverse are reviewed. Expect 35, 10, 1 and 1 postflight rows, all true. Check the private schema at the gateway. The optional fixture run checks the ten old public names and repeats P1 policy-dependent paths using real sessions. Repeat SEC-03/04, FINAL-A and FINAL-B sequentially and reconcile the Advisor by signature.

```powershell
Invoke-StagingSqlFile "$p2/20261218000009_final_sec_p2b.sql"
Invoke-StagingSqlFile "$p2/20261218000010_final_sec_p2b_verify_readonly.sql"
$env:GYMAPRA_HOSTED_TEST_APPROVED = 'YES_STAGING_HOSTED_TESTS'
try { Invoke-ReleaseNode tests/integration/final-sec-p1-hosted.mjs --after-p2b }
finally { Remove-Item Env:GYMAPRA_HOSTED_TEST_APPROVED }
```

After the approved backend sequence, hand the exclusive staging window to QA-02. Its owner-run command from the repository root is below. Follow the manual transport and device checks in `tests/smoke/OWNER-ACCEPTANCE-CHECKLIST.md`.

```powershell
$env:GYMAPRA_SMOKE_APPROVED = 'YES_STAGING_SMOKE'
try {
  npm.cmd run test:smoke -- owner-single-branch.spec.ts --workers=1
  if ($LASTEXITCODE -ne 0) { throw 'Founder acceptance or fixture cleanup failed' }
} finally { Remove-Item Env:GYMAPRA_SMOKE_APPROVED }
```

## Production change and recovery order

1. Under separate read-only production approval identify project `isuuitopdcplbmsbboel`, role, read-only setting, PostgreSQL version, exposed schemas, four bucket states, Auth and application populations. Reconcile migration history with actual definitions, triggers, policies, owners, effective grants, constraints and pre/postflight results. SQL Editor changes may have no migration history entry. Mark each candidate applied, absent or partial/drifted with evidence. Stop on partial state. Include legacy attendance, quick migration, follow-ups and required enum/table dependencies. SEC-02 and SEC-03/04 are reported deployed. Avoid replay. Master schema, competing historical drafts and older proposal versions are excluded.
2. Capture tested recovery point, exact pre-change catalog, ownership/ACLs, function definitions, policies, custom Auth/Storage changes, bucket settings and object recovery plan. Test restoration off production. Record current Vercel deployment and domain alias. Protect backups and credentials. Approve a maintenance window, migration operator and rollback owner.
3. Use the exact inventory below in order after comparing fingerprints. First three files are SEC-03/04 baseline, R1 and its verifier. Each later pair is migration then read-only postflight. FINAL-A includes SEC-05 base, trainer increment and SEC-06 persistence. FINAL-B precedes P1. Treat FINAL-A/B production installation as unknown until reconciled. P1 precedes either P2. Apply only proven absent, approved candidates whose hosted regression passed. Each verifier is a manual result gate. Separate owner approval covers each production write. B1 is local verification work. The final two inverse files are recovery-only.
4. On SQL failure roll back the open transaction and inspect the baseline before resuming. After commit, capture failing state. For P2 use the matching pre-reviewed inverse only after drift comparison and separate approval. Reverse P2-B before reverting P1. Use the captured P1 inverse procedure in FINAL-SEC-REMEDIATION-PLAN.md, including restoring memberships_select in place. For FINAL-A/B and financial changes use compatible prior application plus reconciled forward repair, or an isolated recovery-point restore and separately approved cutover. Preserve transactions and Storage objects created since the snapshot.
5. Bind Vercel Preview and Production to the intended project separately. Review Node/runtime and webpack compatibility, public Supabase URL and anon/publishable key at build time, server-only SUPABASE_SERVICE_ROLE_KEY and HTTPS NEXT_PUBLIC_APP_URL at runtime. Verify preview protection and exact callback/recovery URL allowlists, Site URL, mail sender, confirmation template and expiry. Exercise signup confirmation, reset and verified invite recipient with controlled mailboxes. Keep signed URLs and raw tokens out of logs.
6. Production currently serves Coming Soon per owner. The candidate root serves the application landing page. Keep the current public deployment/domain alias while testing a protected preview. Verify both the root and direct app/signup/API routes under the chosen access restriction. Obtain separate approvals for commit/merge, Vercel deployment and public alias/Coming Soon switch. Limit initial onboarding to the agreed founder group using an actual access control or approved account-admission settings. A landing page alone cannot enforce admission to Supabase Auth.
7. Post-deployment check public page identity, protected route redirects, Auth callback origin/session, schema postflights, tenant scoping, private bucket status and aggregate financial/attendance reads. Production fixture writes require separate approval. Watch Vercel errors and latency, Auth failures and mail delivery, PostgREST denials versus 5xx, payment conflicts, financial discrepancies and Storage errors. Assign a named operator to stop onboarding and restore the prior landing deployment on unexplained cross-tenant reads, duplicate charges or missing financial history. Preserve sanitized run IDs, affected rows, timestamps and deployment IDs for investigation.

### Operator commands for an approved production window

After the separate access approval, the database operator can use this read-only identity check. Configure trusted TLS roots. Keep the password in the interactive prompt.

```powershell
$productionDb = 'host=db.isuuitopdcplbmsbboel.supabase.co dbname=postgres user=postgres sslmode=verify-full'
& psql -X -W -v ON_ERROR_STOP=1 -d $productionDb -c "BEGIN READ ONLY; SELECT current_database(), current_user, current_setting('transaction_read_only'), current_setting('server_version_num'); SELECT to_regclass('supabase_migrations.schema_migrations') AS history; COMMIT;"
if ($LASTEXITCODE -ne 0) { throw 'Production identity or connectivity check failed' }
```

If the history relation exists, read its versions in a read-only transaction. Compare them with the catalog evidence and file hashes before deciding which steps are pending. For each approved pending migration use the exact file from the inventory followed by its matching verification file. Execute one file per invocation. Use a clean operator shell and enter the reviewed relative path when prompted. This example intentionally excludes the inverse files and the previously reported SEC-03/04 baseline from the forward migration selection.

```powershell
$candidate = Read-Host 'Exact approved inventory path'
$matchesInManifest = @($manifest | Where-Object { $_.Matches[0].Groups[1].Value -ceq $candidate })
if ($matchesInManifest.Count -ne 1 -or $candidate -match '/recovery/|/202612160000') { throw 'Unapproved forward path' }
if ((Get-FileHash -LiteralPath $candidate).Hash -ne $matchesInManifest[0].Matches[0].Groups[2].Value) { throw 'Changed bytes' }
& psql -X -W -v ON_ERROR_STOP=1 -d $productionDb -f $candidate
if ($LASTEXITCODE -ne 0) { throw 'Stop production change and reconcile catalog' }
```

Use the manifest check below before this procedure. For a separately approved committed P2 reversal on staging use `Invoke-StagingSqlFile "$p2/recovery/p2a_inverse.sql"` or `Invoke-StagingSqlFile "$p2/recovery/p2b_inverse.sql"` as appropriate. In production use the operator's verified production connection and the specifically approved, fingerprint-matched inverse in a separate change. Compare definitions, privilege and policy snapshots, schema cache and successful authorized workflows after reversal.

### SHA-256 on exact local bytes

```text
supabase/proposals/20261216000008_sec03_04_unified_atomic_rollout.sql 398C73B5682D86F25D1CBECC3A640D943527F5E4230AEF624D829BE941390E86
supabase/proposals/20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql 0E20D4E17EFE2386BC83E83DB93F376AD95B8E788AA3D19C4671CB6CFB9AADF5
supabase/proposals/20261216000010_sec03_04_r1_verify_readonly.sql E3FE5CA08C66CDD3FBD8DCFB85DF46657BC48B8F255F8937BBB5E3913281DA25
supabase/proposals/20261217000001_sec05_secure_storage_architecture.sql 3097AFF600C0FF7746A74D3B55D15C62795BA760C259C3DABE039877F8E55D33
supabase/proposals/20261217000002_sec05_verify_readonly.sql 6A20BCEE0213E6E056F4604AB37DEB454B5D5517D3090A078A61C0AF909712C2
supabase/proposals/20261217000003_sec05_r2_trainer_avatar_access.sql C910B8D3D6611107F0E2A53B3ADF96189799D9BED37945FC0D5D5970F622578C
supabase/proposals/20261217000004_sec05_r2_verify_readonly.sql 33A993FB05C4F5E0AE6B63CFC67A1F0947AFA331524F0AC6F7B46E55EC37EEF8
supabase/proposals/final-a/20261218000001_sec06_persistence.sql CF914BD3F5A3309C9BEAFA7275001763A531B5C2A354CDDF0D7E1A0C63EC144D
supabase/proposals/final-a/20261218000002_sec06_verify_readonly.sql FA6D04415F70C7DD8E5FF15A86DC4EDB043CD551034C82137100637A78C7F9FA
supabase/proposals/final-b/20261218000003_final_b.sql 56122FDC1EB25D0CCDBE7B1ECE90002C714318BC0148000E2A4E4BABD69AE253
supabase/proposals/final-b/20261218000004_final_b_verify_readonly.sql 6CA4B93BC8879AC3EF444AA05CE7F2A9239868A1085D9AD06F8F0EEA976A5716
supabase/proposals/final-sec/20261218000005_final_sec_p1.sql 4AD8ABD54DDBF105FE65AF7DE3F09D3ED97F6561318A71A9F1E11BD76838960D
supabase/proposals/final-sec/20261218000006_final_sec_p1_verify_readonly.sql 898C6A323750C8ED7E4CEFA1605535C8F7DD6A7386DE2C36AB1773DD9A9E4CD8
supabase/proposals/final-sec/p2/20261218000007_final_sec_p2a.sql 9AECF94B338DE00D1E65E4EB9EB900939374E5CF50385962370CD3604EAD3A19
supabase/proposals/final-sec/p2/20261218000008_final_sec_p2a_verify_readonly.sql BA355000A05A847D014D449534512B400EB6BCF97798ED28DCED942CE24F86AC
supabase/proposals/final-sec/p2/20261218000009_final_sec_p2b.sql 38D4747685D85A15286DE39B6B6DE3DB1B9E85F3D916CF058D71478F8A044C7E
supabase/proposals/final-sec/p2/20261218000010_final_sec_p2b_verify_readonly.sql 04222D39E1B87E9515AB5C4FFADA9A4546AED29A75C68C7D6E63519D1A149457
supabase/proposals/final-sec/p2/recovery/p2a_inverse.sql 45362E56F61726D9C4DDA79045B308B201C55B70B540C21B5B2A313B0A0235F6
supabase/proposals/final-sec/p2/recovery/p2b_inverse.sql 85B63B284EF6F92F430CC3669E46C9DB7BEF107EF2CBF960D0A5E9475915604E
```

Recheck the inventory from the repository root before every environment change.

```powershell
$manifest = Select-String -Path supabase/proposals/rel-01/REL-01.md -Pattern '^(supabase/\S+\.sql) ([A-F0-9]{64})$'
if ($manifest.Count -ne 19) { throw 'Incomplete SQL manifest' }
foreach ($row in $manifest) {
  $match = $row.Matches[0]
  if ((Get-FileHash -LiteralPath $match.Groups[1].Value).Hash -ne $match.Groups[2].Value) { throw "Fingerprint mismatch in $($match.Groups[1].Value)" }
}
```

## Historical REL-01 local results

The 19 manifest entries matched the local files. All six FINAL-A, both FINAL-B and all six P2 entries also matched their respective historical reports. Standard Git working-tree and index whitespace checks passed, as did raw whitespace checks on the four release files. Forcing core.autocrlf=false across concurrent changes flagged line endings in three QA-owned smoke files. Local evidence refers to the files present during each run in the shared working tree.

561/561 unit tests in 68 files. TypeScript exit 0. ESLint exit 0 with 25 warnings and zero errors. P2 disposable PostgreSQL 7/7 groups, including effective/inherited grants, role isolation, inverse, replay, queue CRUD and P1 financial/Storage behavior. Five aggregate checks executed on a disposable FINAL-B/P1 baseline with zero violations. Node infrastructure tests 36/36. P1 syntax and scoped ESLint passed. Isolated Next 16.5.3 production webpack build generated 12 static pages and passed loopback startup and shutdown with synthetic keys. npm lockfile audit returned zero known vulnerabilities. Current owner-approved hosted regression, QA-02 acceptance and production reconciliation remain pending.

```powershell
npm.cmd run test:unit -- --maxWorkers=3
npm.cmd run typecheck
npm.cmd run lint
$env:FINAL_B_PG_TOOLS = Join-Path $env:TEMP 'gymapra-final-b-pg-tools'
node tests/integration/final-sec-p2-local.mjs
node --test tests/integration/final-b-infrastructure.test.mjs tests/smoke/environment.test.mjs tests/smoke/cleanup.test.mjs
node --check tests/integration/final-sec-p1-hosted.mjs
node tests/integration/sec05-storage-staging.mjs --local-build-check
npm.cmd audit --package-lock-only
git diff --check
git diff --cached --check
```

## REL-03 founder execution

**NO-GO for protected founder acceptance.** P1 passed. OWN-01 and OWN-02 passed on separate attempts. OWN-03 failed, and OWN-04 and OWN-05 have no hosted result. Keep Coming Soon in place. No preview deployment, production access, P2 installation or Git checkpoint was authorized.

Staging P1 passed, exit 0, for final-b-213994c1-8c24-49ff-80e7-79f5f35d80fe. A separate recovery process exited 0 with zero users, accounts, gyms, staff, branches and grants. Recovery now rejects truncated inventories and foreign linked members before deletion. Local gates returned exit 0 for 561 unit tests, 37 infrastructure tests, TypeScript, lint (24 warnings), five-test Playwright discovery and the isolated production build. The build checked 98 browser scripts for the synthetic server credential and verified the public positive control. Scanning 381 tracked paths found zero matches for the checked private-key, Supabase secret-key and service-role JWT patterns. Additional disposable checks verified duplicate payment rejection, imported balances, retry identities, attendance and populated invariant checks.

Final local recheck after the smoke transport and orphan-guard changes passed 38/38 infrastructure tests, TypeScript, scoped ESLint and discovery of the three remaining tests, all exit 0. The earlier full unit, lint and build results cover the application. P2-A is the first proposed security change under separate approval. P2-B may wait. Neither resolves staging connection failures.

### Owner workflow evidence

The approved target was `qlnixtidydervmkldiyw` via a disposable loopback Next server and Chromium. One worker, zero retries and stop on first failure. The browser receives each actual local action response in full via Playwright with zero redirect hops or retries. The server bounds staging fetches to two at a time. This is a functional check. The separate PostgreSQL tests cover concurrency.

OWN-01 passed on `0d079090-947` including owner, account, one workspace, one branch and the ₹1,000 plan. Earlier failed attempts `a90fa1e4-d19`, `b1683fac-2eb`, `cd53094e-9e4`, `4c201c25-1d0`, `8c0e4e89-bcf` and `a96bf7a5-7dd` exposed aborted response streams, a cold route timeout and intermittent upstream timeouts. All returned eight zero counts on separate checks.

OWN-02 on `a894fa77-a34` hit a transport reset and failed Auth inspection before cleanup. A dry run identified exactly one owner workspace. Guarded recovery verified ownership and deletion. A separate check after a failed Auth lookup confirmed eight zeros. On `3bda53cc-769` the ₹600 and ₹400 payments, receipts and zero balance matched, but two data connection timeouts failed the test. Cleanup and separate checks passed. The suite exits 1 on any such fault even when financial assertions pass.

OWN-02 passed on `9cf30540-bb4`. OWN-03 on `b6c8b968-12a` completed the assignment, ₹500 due, ₹1,000 early renewal, receipt, retained current eligibility and single attendance row after duplicate submission assertions. Two server data fetches failed with `UND_ERR_CONNECT_TIMEOUT`. The run exited 1. No application-level mismatch was demonstrated. Both markers passed teardown and independent checks (8/8 zero, exit 0). All ten owner markers have a separate zero-count result. Marker checks discover linked records through Auth and exact workspace names. The teardown also checks dependent records by ID. These checks do not assert that the entire staging database is empty.

Restart at OWN-03 only after a stable staging connection and approval to resume following the stop. Four successful TLS handshakes did not predict sustained workflow connectivity. Retain zero retries and fail-fast. Require all three cases to pass and independently check cleanup before founder handoff.

```powershell
$env:GYMAPRA_SMOKE_APPROVED = 'YES_STAGING_SMOKE'
try {
  npm.cmd run test:smoke -- owner-single-branch.spec.ts --workers=1 --grep 'OWN-0[3-5]' --output=smoke-artifacts/rel03-next
  if ($LASTEXITCODE) { throw 'Stop and inspect the failed case and cleanup' }
} finally { Remove-Item Env:GYMAPRA_SMOKE_APPROVED }
```

For each printed marker after the process stops, verify the counts independently. A dry run can return exit 0 when rows exist.

```powershell
$tag = Read-Host 'Exact owner fixture marker'
$inventory = node tests/smoke/recover.mjs "--run=$tag" --check
if ($LASTEXITCODE) { throw 'Inspection failed' }
$counts = $inventory | ConvertFrom-Json
if ($counts.runTag -ne $tag) { throw 'Wrong marker' }
foreach ($field in 'users','owners','accounts','gyms','branches','gymUsers','members','profiles') {
  if ($counts.$field -ne 0) { throw "Missing or nonzero count for $field" }
}
```

Do not advance on a failed test, failed inspection or nonzero count. Reconcile only the exact marker within the approved scope. The two pending attendance assertions are labeled `policy decision pending`. Recommend excluding frozen-only and unassigned grace overrides from the founder workflow pending an owner decision. This is a manual restriction. No business rule was changed.

### REL-03 change inventory

- `tests/integration/` — `attendance-security-and-rpcs.isolated.test.ts`, `database-invariants.test.ts`, `phase-2-invitations.test.ts`, `quick-migration.isolated.test.ts`, `final-b-cleanup.mjs`, `final-b-infrastructure.test.mjs`, `sec05-storage-staging.mjs`.
- `tests/smoke/` — `owner-single-branch.spec.ts`, `fixtures.ts`, `network.cjs`, `server.js`, `environment.test.mjs`, `cleanup.mjs`, `cleanup.test.mjs`, `OWNER-ACCEPTANCE-CHECKLIST.md`.
- `supabase/proposals/` — `rel-01/invariants_readonly.sql`, `rel-01/REL-01.md`, `final-sec/P1-HOSTED.md`. Several files include pre-existing changes. Review hunks separately.

### Protected preview and selective checkpoint

The checkout has no linked Vercel project file or installed Vercel CLI. After deployment approval, use the existing project's **Preview** environment with Deployment Protection and named founder access. Configure the staging Supabase URL and public key at build and runtime, keep the staging service credential server-only, and set NEXT_PUBLIC_APP_URL to the exact protected HTTPS origin. Align Auth Site URL and redirect allowlists with the intended staging callbacks. Test the preview URL and a direct application URL in a signed-out browser, then sign in as the approved founder. Verify email confirmation, password reset, callback origin and session handling using the controlled inbox in the manual acceptance checklist. Preview protection, deployed configuration and email delivery still need operator evidence. Retain the public domain alias on Coming Soon. To withdraw the preview, revoke founder access and restore the previously accepted preview deployment.

Before an approved checkpoint, inspect mixed tracked files with `git diff -- <path>` and whole new files with `git diff --no-index -- /dev/null <path>`. Select REL-03 integration, recovery, smoke and report changes using `git add -p -- <tracked-path>` and `git add -- <reviewed-new-file>`. Inspect `git diff --cached`, `git diff --cached --name-status` and `git diff --cached --check`. Reconcile the required P1 application and QA-01 untracked dependencies with their owners and build the selected checkpoint in isolation before deployment. Exclude credentials, browser artifacts, historical SQL drafts and unrelated working-tree edits.
