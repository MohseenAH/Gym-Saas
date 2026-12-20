# FINAL-CORE-01 checkpoints

0. Base `ui/prelaunch-refinement` at `dae1c99`. Preserve existing tracked and untracked work, including the uncommitted P1/P2 candidates. Reuse REL-04 (all five owner scenarios), P1 hosted and cleanup evidence. The previous REL-03 stop is historical. The local REL-02A recovery snapshot predates SEC-03/04. Current production state needs independent confirmation. Remaining work covers targeted scan fixes, offline runtime checks, release reconciliation and approvals.

## 1. Security corrections

- Global nosniff, no-referrer, frame denial and same-origin camera with microphone/geolocation disabled. Removed framework branding. [Vercel HSTS](https://vercel.com/docs/headers/response-headers) stays at the edge. Check actual HTTPS responses before launch. No live domain inspection or new CSP.
- The privileged Supabase factory is server-only. Canonical UUID path segments and tenant/entity matching protect signing, attachment and privileged deletion. Existing legacy URL reads remain compatible. Upload, removal and signing authenticate before parsing. Masked raw Storage, dashboard, modal, attendance and expense exceptions. Kept known authorization, validation and duplicate-key results.
- Browser preference cookies use encoded values, SameSite=Lax, path / and Secure over HTTPS, including clearing preferences. Recovery marker tests check HttpOnly, Secure and Lax. Session handling stays with [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/advanced-guide).

## 2. Reconciliation and ordered manifest

[REL-01 exact paths and SHA-256](REL-01.md#sha-256-on-exact-local-bytes) remains the manifest for 19 existing files including verifiers and two recovery-only inverses. All 19 matched. Use the order below, inserting CORE after P1. Only promote confirmed missing steps after all earlier dependencies and their checks pass. No bulk push, history repair or numeric glob replay.

| Order | SQL under supabase/proposals unless indicated | Staging evidence and gate |
|---|---|---|
| 0 | Existing baseline in supabase/migrations through 20261215000007 | Verify enums, identity/RLS, Quick Migration 20261214 schema + RPC, QM02, attendance 02–05, QM03 and follow-ups 07 by effective objects. Later replacements take precedence. Prior workflow passes establish behavior only. |
| 1 | 20261216000008 → 09 → check 10 | SEC-03/04 installed and verified on staging, 21 prior tests. Split drafts superseded. |
| 2 | 20261217000001 → check 02 → 03 → check 04 | Secure Storage then trainer read-only increment. Four private buckets and attachment checks. |
| 3 | final-a/20261218000001 → check 02 | SEC-06 persistence, attendance reason and wrapper. Use final-a only. Steps 2–3 verified by sec05-864d80de, 5/5 with 22 empty categories. |
| 4 | final-b/20261218000003 → check 04 | Commercial and lifecycle controls, 7/7 SQL, 5/5 hosted, 20 empty categories. |
| 5 | final-sec/20261218000005 → check 06 | P1 installed, hosted final-b-213994c1-8c24-49ff-80e7-79f5f35d80fe passed with cleanup. Confirm private schema excluded from API. |
| 6 | final-core/20261218000011 → check 12 | Required attendance change, local only. Last staging evidence predates it. Confirm prior body and ACL before scheduling. Require both rows true. |
| 7 | final-sec/p2/20261218000007 → check 08 | P2-A verified locally. Hold for PostgreSQL 17+, external legacy-client confirmation and approval. Preserve canonical onboard_workspace_v1, service constructors, Storage queue CRUD, protected policy-free tables and both invitation previews. Remove direct authenticated constructors and service TRUNCATE, REFERENCES, TRIGGER, MAINTAIN. Expect 6/8/5 true rows. |
| Deferred | final-sec/p2/20261218000009 → check 10 | P2-B moves ten predicates. Independent of A, not required for CORE. No hosted promotion requested. |

**Production for every row remains pending inspection.** SEC-02–04 were reported installed. REL-02A (17 tables, 49 policies, 23 functions) predates those later changes. No current absence, partial installation or parity inferred. Stop on drift, missing dependencies or incomplete evidence. SQL Editor history may omit manual changes. [Supabase migration guidance](https://supabase.com/docs/guides/deployment/database-migrations).

```text
supabase/proposals/final-core/20261218000011_attendance_grace.sql A18ABDC2015E8685ACC9292E279B2546BD54043943C46AA0FD0FCE0F3F72F482
supabase/proposals/final-core/20261218000012_attendance_grace_verify_readonly.sql 38E1DFB276DE6CC3C3F5A66F874046E29760B5007D55662A23D289C08A147736
supabase/proposals/final-core/inspect_release_readonly.sql 5F97AFE86BB927245401A6DC2029B7660A10C0522F19FA46B6EC254F045AFC73
```

## 3. Reliability and attendance decision

Founder Option 1. Normal attendance needs active member and eligible active membership, including trial. Current takes precedence over frozen or future. Future-only remains denied. Grace requires scoped expiry when there is no current or upcoming membership. Frozen-only, cancelled-only, missing, inactive and suspended cases cannot use grace. Existing owner, partner and assigned manager authority, actor and reason persist. The profile now asks for a reason and the browser passes it to the five-argument RPC. Existing four-argument wrapper retained. No configurable grace. No changes to payment, renewal, imported balances, expense amounts or tenant rules.

Three separate sessions checking in the same mixed trial/frozen member returned one ID and one insertion. Blank and oversized reasons, ordinary staff/trainer overrides, unrelated gym, branch and anonymous attempts were rejected. Verified persisted audit values after retry. Both overloads verified before and after P2. Historical P1 and REL-04 (OWN-01–05, EXP-02, zero residual fixtures) retained. Reused prior enrollment, renewals, partial dues, receipts, import, follow-ups and reporting coverage. No hosted reruns.

## 4. Runtime evidence

Local production Chromium on /login, /signup and /forgot-password verified four headers, absent framework header, no console/page errors, no service marker in documents and no checked auth artifacts in local/session storage or cookies. /app returned 307 to login. Three unsigned invalid Storage requests returned 401 with no-store. Six worker checks used the real fetch handler against a synthetic HTTPS origin because loopback bypasses the worker. No client source map files. The public marker was present and the service marker absent across 99 scripts. These are bounded checks.

Cached ZAP 2.17.1 imported only three sanitized public HTML GETs from the first build. Network disabled, no spider, active scan or submission. Exit 0, one medium alert type (CSP absent on all three), no high alerts. Keep this as a medium hardening item. Trial a report-only policy against theme initialization, Next scripts, camera, worker and Storage before enforcement. Local archive and results are ignored under .next/passive-vOqQXY. No authenticated cookies, protected traffic, hosted headers or email delivery inferred. The final build repeated Chromium checks after expense exception handling and attendance text changed.

## 5. Local regression checkpoint

All final commands exited 0. From v2 use PowerShell.

```powershell
npm.cmd run test:unit -- --maxWorkers=3 --reporter=default
node --test tests/integration/final-b-infrastructure.test.mjs tests/smoke/environment.test.mjs tests/smoke/cleanup.test.mjs
$env:FINAL_B_PG_TOOLS = Join-Path $env:TEMP 'gymapra-final-b-pg-tools'
node tests/integration/final-sec-p2-local.mjs
npm.cmd run typecheck
npm.cmd run lint
node tests/integration/sec05-storage-staging.mjs --local-build-check
npm.cmd run test:smoke -- workflows.spec.ts --grep "CORE assigned manager|SMK-11 reject unauthorized access by foreign owner" --list --reporter=list
git diff --check
git diff --cached --check
```

571/571 unit tests in 68 files, 39/39 environment and cleanup tests, nine disposable PostgreSQL groups including inspection SQL, overload checks and P2 rollback/replay. TypeScript clean. ESLint 0 errors, 24 warnings. Isolated Next 16.5.3 webpack build and shutdown passed with dummy keys. Two Playwright tests discovered only. Initial unit run caught an outdated raw error expectation and over-redacted guard denial. Updated the error expectation and retained the guard denial. Focused Storage 23/23 and expense/security 22/22 are subsets. Previous dependency, Gitleaks and Semgrep evidence remains scoped to its original coverage.

## 6. Execution and recovery gates

**Pending approval.** No hosted changes made. Check exact project identity in the control plane, TLS host, PostgreSQL version, API schema exclusions including gymapra_p1_private, functions and permissions. Use a fresh operator shell. Verify bytes first.

```powershell
$release = 'supabase/proposals/rel-01'
$manifest = @(Select-String -Path "$release/REL-01.md","$release/FINAL-CORE-01.md" -Pattern '^(supabase/\S+\.sql) ([A-F0-9]{64})$')
if ($manifest.Count -ne 22) { throw 'Incomplete inventory' }
foreach ($item in $manifest) {
  $g = $item.Matches[0].Groups
  if ((Get-FileHash -LiteralPath $g[1].Value).Hash -cne $g[2].Value) { throw $g[1].Value }
}
$core = 'supabase/proposals/final-core'
```

**Staging only** after SQL approval, compare baseline and export the current function definition, owner and ACL first. Use `Invoke-StagingSqlFile` defined in [REL-01](REL-01.md) with `sslmode=verify-full` against qlnixtidydervmkldiyw. Stop at each failure. Do not apply 11 on matching post-state or unknown drift.

```powershell
Invoke-StagingSqlFile "$core/inspect_release_readonly.sql"
# Only after P1 and prior FINAL-A body are confirmed and the change is approved
Invoke-StagingSqlFile "$core/20261218000011_attendance_grace.sql"
Invoke-StagingSqlFile "$core/20261218000012_attendance_grace_verify_readonly.sql"
Invoke-StagingSqlFile "$release/invariants_readonly.sql"
```

Require two true functions and five invariant checks with zero violations. Record populations. Use separate fixture approval and .env.staging.local. Run the following one step at a time. Require exit 0 and verified teardown before continuing. On failure stop after cleanup and inspect the printed run marker. Never use global deletion.

```powershell
$env:GYMAPRA_HOSTED_TEST_APPROVED = 'YES_STAGING_HOSTED_TESTS'
try { & node_modules/.bin/vitest.cmd run tests/integration/attendance-security-and-rpcs.isolated.test.ts --maxWorkers=1 }
finally { Remove-Item Env:GYMAPRA_HOSTED_TEST_APPROVED }
$marker = Read-Host 'Attendance fixture marker'
node --env-file=.env.staging.local tests/integration/final-b-recover.mjs "--run=$marker" --check

$env:GYMAPRA_SMOKE_APPROVED = 'YES_STAGING_SMOKE'
try { npm.cmd run test:smoke -- workflows.spec.ts --workers=1 --grep 'CORE assigned manager' --output=smoke-artifacts/core-manager }
finally { Remove-Item Env:GYMAPRA_SMOKE_APPROVED }
$tag = Read-Host 'CORE fixture marker'
npm.cmd run test:smoke:recover -- "--run=$tag" --check

$env:GYMAPRA_SEC05_APPROVED = 'YES_STAGING_STORAGE'
try { node --env-file=.env.staging.local tests/integration/sec05-storage-staging.mjs }
finally { Remove-Item Env:GYMAPRA_SEC05_APPROVED }
```

Require zero residual fixture counts. Independently compare pre/post Auth, workspace and four-bucket counts and recorded object keys for Storage. Scope the browser check to the manager regression (owner ₹1,250, manager ₹500, no other-branch note, denied write and settings redirect). Preserve prior P1 cross-tenant evidence. If a new hosted cross-tenant check is required, use the same smoke command with grep `SMK-11 reject unauthorized access by foreign owner` and independently verify its fixture IDs. No blanket reruns. Under a separately approved protected HTTPS preview inspect actual session and preference cookie flags without values, signed-in console, response fields and storage, camera, theme, callback/recovery and worker caches. No authenticated HAR retention.

**Production inspection only** requires explicit access approval. Use the same catalog script on both approved targets and compare results privately. The script reads metadata and bucket configuration. If the history relation exists, request versions separately. Review differences in definitions, effective execution, ACLs, RLS, triggers, constraints and unique indexes against the intended step and its paired verification SQL. Null API schema settings require dashboard verification. No customer rows needed.

```powershell
$prod = 'host=db.isuuitopdcplbmsbboel.supabase.co dbname=postgres user=postgres sslmode=verify-full'
& psql -X -W -v ON_ERROR_STOP=1 -d $prod -f "$core/inspect_release_readonly.sql"
# Only if history exists
& psql -X -W -v ON_ERROR_STOP=1 -d $prod -c 'BEGIN READ ONLY; SELECT version FROM supabase_migrations.schema_migrations ORDER BY version; COMMIT;'
```

**Recovery.** Require fresh database snapshot/PITR evidence, logical schema and grants including default privileges and custom Auth/Storage policies, a separate Storage object backup and successful isolated restore before any production write. Assign operator and rollback owner. Preserve the public Coming Soon alias. For failed transactions roll back and compare baseline. For committed CORE regression restrict check-ins and use reviewed forward repair. Only under separate approval restore the captured five-argument definition in place and verify ACL and both overloads. That rollback restores the old grace gap. Never delete attendance history. Follow [REL-01 recovery order](REL-01.md#production-change-and-recovery-order) for P2 inverses, P1 in-place policy recovery and financial data reconciliation. No production restore proven here.

**Deployment.** Separate Preview and Production credentials. Match public URL/key at build and runtime. Keep service key server-only. Confirm Node/webpack, HTTPS app and Auth Site URLs, allowed callbacks, verified sender and controlled mailboxes. Protect direct signup and app routes as well as root. Monitor denials, 5xx, duplicate financial events, Storage and Auth failures. Retain prior deployment until explicit release approval.

## 7. Reuse and disposition

Reuse `lib/actions/onboarding.ts` with onboard_workspace_v1, 14-day Starter trial, pilot code and `lib/actions/gym.ts` redemption. Preserve private pilot grants, unset commercial limits, approved manual service activation and deferred expiry lockout. Use existing verified staff recipient and revocation flow, signup confirmation, callback and recovery. Coming Soon remains a deployment boundary. No early access or subscription policy changes. For FINAL-UI-01 replace remaining customer-facing Contract labels in membership, bulk assignment, enrollment/profile, dashboard and reporting views with Membership. Keep technical names unchanged.

**READY FOR UI REFINEMENT locally.** No confirmed unresolved critical/high issue in this bounded change set. Hosted attendance policy enforcement, authenticated Storage/manager checks, production evidence, recovery proof and protected HTTPS checks remain release gates. External legacy-client compatibility gates P2-A separately. P2-B deferred. No hosted database connection, fixture creation, production change, commit or deployment.

## File inventory

48 paths touched in this pass. Six new files are the preference setter, three final-core SQL files, this report and the loopback runtime check. Other paths include existing uncommitted work. Do not stage them wholesale.

```text
next.config.ts
app/api/storage/remove/route.ts
app/api/storage/signed-url/route.ts
app/app/[gymId]/attendance/page.tsx
app/app/[gymId]/dashboard/error.tsx
app/app/[gymId]/members/[memberId]/page.tsx
components/attendance/attendance-dialogs.tsx
components/attendance/staff-checkin-client.tsx
components/branches/branch-manager-client.tsx
components/expenses/expense-ledger-client.tsx
components/expenses/expense-overview-client.tsx
components/follow-ups/follow-ups-client.tsx
components/layout/app-shell.tsx
components/layout/shell-controls.tsx
components/members/member-profile-client.tsx
components/members/renew-membership-modal.tsx
components/memberships/assign-membership-modal.tsx
components/memberships/bulk-assign-modal.tsx
components/memberships/plan-form-modal.tsx
components/staff/invite-staff-modal.tsx
lib/actions/attendance.ts
lib/actions/expenses.ts
lib/attendance/manual-checkin-client.ts
lib/preference-cookie.ts
lib/storage/constants.ts
lib/storage/lifecycle.ts
lib/storage/orphans.ts
lib/storage/private-urls.ts
lib/supabase/middleware.ts
lib/supabase/service.ts
supabase/proposals/final-core/20261218000011_attendance_grace.sql
supabase/proposals/final-core/20261218000012_attendance_grace_verify_readonly.sql
supabase/proposals/final-core/inspect_release_readonly.sql
supabase/proposals/rel-01/FINAL-CORE-01.md
tests/integration/attendance-security-and-rpcs.isolated.test.ts
tests/integration/core-runtime-local.mjs
tests/integration/final-sec-p2-local.mjs
tests/integration/sec05-storage-staging.mjs
tests/smoke/workflows.spec.ts
tests/unit/attendance-ultra-fast.test.ts
tests/unit/auth-recovery-and-redirects.test.ts
tests/unit/auth-themes.test.ts
tests/unit/expenses-sync.test.ts
tests/unit/sec02-authorization-foundation.test.ts
tests/unit/sec03-rls-and-rpc-security.test.ts
tests/unit/sec05-image-processing.test.ts
tests/unit/sec05-storage-lifecycle-and-auth.test.ts
tests/unit/sec05-upload-route.test.ts
```
