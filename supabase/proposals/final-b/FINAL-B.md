# GymApra V2 FINAL-B completion report

**VERIFIED ON STAGING AND CLOSED · 18 December 2026**

Branch `ui/prelaunch-refinement` follows FINAL-A checkpoint `98f7027358fe300b5188bc7d5bec9e6c76a5c4d9`. See [FINAL-B-SCOPE.md](FINAL-B-SCOPE.md) for the approved scope. Production remains untouched. This checkpoint covers staging only.

## Hosted staging evidence

The owner confirmed the following results for `qlnixtidydervmkldiyw`. The SQL fingerprints below identify the exact files used. No migration or integration test was repeated during closure.

| Check | Result |
| --- | --- |
| Database verification | 7/7 passed |
| Integration run | `final-b-3c5dd6ea-f2ef-4b75-8ce6-9628029166ae` |
| Integration phases | 5/5 passed |
| Harness cleanup | Verified |
| Independent cleanup | 20/20 categories checked, zero matching records |

## Implementation and acceptance

| Area | Behavior and acceptance criteria | Evidence |
| --- | --- | --- |
| Account and workspace | Signup and onboarding call one transactional RPC. It takes the SEC-03 owner lock, calls the existing verified-email provisioning path, applies the initial branch name only to a new account and rolls back provisioning if code redemption fails. Same-owner retries must yield one account, gym, branch and owner assignment. | Local PostgreSQL replay, rollback and 14-day timestamp checks. Concurrent provisioning passed in staging phase 1. |
| Terms and capabilities | New owners start on Starter for exactly 14 days under the existing SQL provisioning rule. Paid end takes precedence over trial end. The owner-scoped RPC uses database time and distinguishes trial, pilot, paid and legacy terms. Missing or invalid data cannot manufacture a fresh pilot. Account owners are verified against the selected account. Other roles retain their operational capabilities without owner billing data. | Guard, state-machine and authorization unit tests. Local term and expiry checks. |
| Limits | A shared database resolver reads the tier policy and per-account override. AFTER triggers serialize increases with a parent account lock across all its gyms, including direct writes, imports and invitation acceptance. The migration counts active branches, all member rows and active non-owner gym assignments. Updates to existing records and reductions remain possible. No business records are removed on subscription changes. | Local authenticated branch and member races across two gyms, concurrent staff acceptance, bulk partial failures, capacity retry and above-limit retention passed. Staging phase 3 passed. |
| Subscription control | The service-role-only RPC takes an absolute expiry, account, operator reference, operation and request UUID. It serializes per account, rejects shortening, rejects active reactivation, constrains extension to the same paid tier and rejects changed retries. An event is inserted once per successful request. | Local privilege, idempotency, conflict and extension tests. Staging phase 5 checks persistent rows and removal of staff access. |
| Pilot | The static draft allowlist and fabricated success date are removed. The grant is issued to one Auth UUID, has a finite validity and a supplied duration, and is checked under account and grant locks. A grant cannot reduce remaining trial time, override paid terms or be replayed. No pilot codes are seeded. | Local owner denial, redemption and replay checks. Staging phase 4 covers cross-account use, role denial, expiration and contention. |
| Authentication | Eight-character creation policy shared by owner and staff signup and reset. Existing password login remains compatible. Signup no longer probes credentials or suggests disabling confirmation. An incomplete login workspace check signs out the local session and fails closed. | Auth regressions include short legacy login, confirmation without session and failed suspended-staff lookup. Real mail transport remains external. |
| Staff | A real recipient email is required alongside the existing contact details. Phone and WhatsApp sharing cannot establish identity. SEC-03 acceptance checks the matching confirmed account before provisioning. Legacy synthetic recipients must be reissued. Reissue atomically revokes the old invitation and inserts a distinct pending row. The client retires the old ID and refreshes after confirmation. A duplicate pending recipient is rejected under a gym and email lock. Suspensions, removal and loss of partner authority revoke related pending links. Role and branch replacement are atomic with both old and new role checks. Direct role and scope writes are closed. No automatic all-branch selection on editing an unassigned employee. | Local wrong-recipient, synthetic-address, stale token, duplicate, invalid scope and ownership escalation checks. Staging phases 2–5 verify real sessions and persisted effects. SMK-09 uses the verified fixture email. |
| Abuse and logging | One Auth signup call per request, existing provider rate controls, random 256-bit tokens, recipient binding, replay protection and duplicate suppression. Commercial events contain IDs, operation, tier and timestamps. Provisioning diagnostics use fixed categories. Staging failures report phase, category and line with separate cleanup reporting. | No secret or token logging in the new runner. Provider configuration and actual delivery have not been exercised. |

### Reconciliation and defaults

The root-level `supabase/proposals/20261218000001_sec06_persistence.sql` and `20261218000002_sec06_verify_readonly.sql` are superseded mixed drafts. Leave them untouched and **do not apply them**. They duplicate FINAL-A and include a replayable shared-code path. The new proposal retains the `redeem_pilot_code_v1(uuid,text)` contract and non-shortening date calculation. The draft integration assertions were moved from the appended section in `tests/integration/sec06-persistence.mjs` to the separate FINAL-B runner. That file again matches the checkpoint. The verified FINAL-A directory and applied migrations are unchanged.

The exact Starter trial source is `supabase/proposals/20261216000008_sec03_04_unified_atomic_rollout.sql`, `create_owner_account` and its v2 wrapper. The identity schema `supabase/migrations/20260922000001_v2_identity_schema.sql` defaults to Starter and 14 days. The former browser pilot fallback of 60 days conflicted with those sources. Existing legacy terms are left in place. The draft's 60 days are used only as an integration fixture example.

| Tier | Branch cap | Member cap | Staff cap | Source |
| --- | --- | --- | --- | --- |
| Starter | NULL | NULL | NULL | No numeric plan caps in the V2 identity schema, SEC-03 provisioning, branch actions, staff actions or commercial draft |
| Pro, including a granted Pro pilot | NULL | NULL | NULL | Same sources |
| Existing enterprise rows | NULL | NULL | NULL | Legacy tier preserved. Excluded from the proposed activation path. |

NULL means no commercial cap configured. The new `plan_limits` rows retain this behavior. A null per-account value inherits its plan. Import payload sizes, pagination and role hierarchy scores remain unrelated. Marketing copy in `lib/landing/landing-data.ts` is not an entitlement contract. The unapproved ₹1,999 Pro amount was removed from the public pricing display and replaced by a contact prompt.

## Owner-decision matrix

| Decision | Options | Recommendation and pending boundary |
| --- | --- | --- |
| Expiry | Continue access, read-only operations, or block access | Prefer read-only with continued historical access. Status expires at the database boundary. Existing workspace access continues pending approval. A comprehensive write restriction would require a separate reviewed database and Storage change. |
| Recovery while expired | Owner self-service, support-assisted recovery, or full lockout | Preserve owner login, settings and assisted renewal. The proposed privileged activation route can recover expired terms. No self-service payment flow. |
| Over-limit downgrade | Grandfather all writes, block growth only, or require remediation before change | Preserve existing rows and block additional usage only. Capacity checks remain dormant while caps are null. Confirm counting rules before configuring limits, including whether inactive members count and whether staff count per assignment or person. |
| Starter and Pro pricing | ₹999/month planned for Starter. Pro amount and launch terms undecided. | Confirm commercial terms before charging anyone. There is no charging mechanism in this batch. |
| Plan caps | Keep uncapped or approve explicit branch, member and staff caps for each tier | Keep all three unset until the owner provides exact values. No automatic downgrades. |
| Feature split | Common feature access or a named premium feature matrix | Preserve the approved SEC-01 capability matrix. No new paid feature restrictions. |
| Pilots | Recipient-bound grant, campaign codes, or no pilot | Prefer individual grants for eligible Starter owners and one successful redemption per account, consistent with SEC-01 T10. Confirm eligibility, repeat policy and duration before issuing any. The current proposal enforces this conservative path only for issued grants. |
| Administration | Restricted operator process, dedicated platform role, or admin console | Prefer a separately authenticated operator with a trusted backend and verified change record. The candidate only grants execution to the service role. The operator UUID is an audit reference supplied by that trusted caller, not proof of human identity. No browser or gym role can invoke it. Require approval before enabling real operator use. |

### Privileged operation contract

For a separately authorized operator environment only, call `manage_subscription_v1(p_account_id, p_request_id, p_operation, p_tier, p_ends_at, p_operator_id)`. Use `activate` for new or expired terms and `extend` for the same paid tier. Supply a finite, later UTC timestamp and a fresh UUID per business decision. Retry only with an identical payload and request UUID. Confirm one matching event and the resolved paid expiry. No customer service key or administrative route is added.

After pilot policy approval, generate 32 cryptographically random bytes in a trusted issuer, encode as uppercase hex and store only the lowercase SHA-256 hex digest of that uppercase text in `pilot_grants.code_hash`. Bind the verified recipient UUID, validity deadline and approved positive duration. Deliver the original once via an approved private channel. Revoke unused grants by setting `revoked_at`. No operator credentials, real grants or prices are part of the migration.

## Defensive review closure

No known high-severity FINAL-B blocker remains for the staging checkpoint identified by the two hashes below.

| Finding | Resolution and release evidence |
| --- | --- |
| FB-01 | The original SEC-03 immutability trigger is installed in the local test. Even the fixture database owner cannot update a token in place. The replacement RPC locks the participating staff rows, checks authority and active branch IDs, revokes the original and inserts a new row. It returns both IDs. Tests cover stale and valid links, wrong recipients, inactive scope, insertion failure rollback and a blocked competing reissue. |
| FB-02 | Both hashes were regenerated after changes. The migration requires SEC-03 identity protections. Its transaction uses a five-second lock timeout and 60-second statement timeout. A blocked migration and an inherited mutation grant both caused rollback locally. |
| FB-03 | Independent PostgreSQL sessions coordinated through observed blocking locks tested owner versus partner duplicates under restrictive visibility, and acceptance racing removal, suspension, direct revocation, link replacement and loss of inviter authority. Both invitation entry points are exercised. Hierarchy checks cover self, owner, partner promotion, suspended partner, unassigned manager, foreign caller, target and branch. |
| FB-04 | Direct table denials require a protected fixture before and after, an unchanged snapshot and either an authorization response or an empty returned representation. Explicit RPC denials require the expected SQLSTATE. Missing RPCs, transport failures, ambiguous empty responses, leaks, lock errors and changed rows fail. The hosted run passed these checks. |
| FB-05 | The dedicated recovery command scans paginated Auth metadata for the exact UUID marker. It rejects foreign associations, uses the shared helper for database cleanup only and verifies cascades before deleting profiles or Auth. Unredeemed pilot grants cascade on Auth deletion. The runner verifies their absence, individual Auth 404s and a fresh marker scan. Recovery tests simulate partial account, profile and Auth failures. |
| FB-06 | Local verification checks both invitation entry points and the private R1 implementation, enabled SEC-03 immutability, restrictive policies, RLS, column and table ACLs including inherited and PUBLIC access, service-role write scope and unconfigured plan limits. The SQL Editor isolation check covers its own session only. The hosted integration run passed the API concurrency checks. |
| FB-07 | The service key is a platform-level secret. A trusted operator process must authenticate and authorize the human independently. A supplied UUID records an assertion by that process. The service role can bypass RLS and may hold existing administrative table grants. This RPC does not contain a compromised service credential. No administrator UI or new trust mechanism is introduced. |
| FB-08 | Current checks below supersede the earlier 529-unit and 29-check snapshot. The earlier single-session fixture omitted the SEC-03 invitation trigger. It is insufficient evidence for this change. |

### Locking and capacity contract

Membership changes and acceptance lock existing staff rows in ID order before invitation mutation. Reissue rechecks the pending row under lock. The original R1 implementation remains behind both authenticated wrappers with direct client execution revoked. Once revocation commits, stale acceptance cannot restore the removed grant. An acceptance which already committed before a later cancellation is a completed operation. No blanket removal of independently accepted staff was introduced.

Duplicate suppression uses a transaction advisory lock per gym and normalized recipient. The definer trigger performs its authority check before looking up hidden rows. Capacity increases use the parent account row across gyms. These paths require READ COMMITTED for fresh snapshots after waiting. A stronger snapshot isolation mode fails closed for guarded operations. The proposal leaves all three commercial caps NULL and does not impose an expiry lockout. Import preserves R1 per-row failure semantics. A capacity rejection is expected as a failed row with code 23514. Retrying a prior success returns already_imported and the original member ID.

## SQL order and SHA-256

The following files under `supabase/proposals/final-b/` match the executed staging fingerprints. Preserve their exact bytes.

| Order | File | SHA-256 |
| --- | --- | --- |
| 1 | [20261218000003_final_b.sql](20261218000003_final_b.sql) | `56122FDC1EB25D0CCDBE7B1ECE90002C714318BC0148000E2A4E4BABD69AE253` |
| 2 | [20261218000004_final_b_verify_readonly.sql](20261218000004_final_b_verify_readonly.sql) | `6CA4B93BC8879AC3EF444AA05CE7F2A9239868A1085D9AD06F8F0EEA976A5716` |

## Local evidence

| Verification | Result |
| --- | --- |
| Unit suite including financial, authorization, Storage, onboarding and environment regressions | 530 passed across 65 files |
| Infrastructure checks using simulated responses and interruption points | 7 passed |
| PostgreSQL 19.0 on loopback, disposable cluster | 9 groups passed with concurrent sessions |
| TypeScript, scoped ESLint, all six FINAL-B module syntax checks, production build with non-secret placeholders and Git whitespace checks | Passed |

The local runner imports the relevant master schema tables, SEC-03 identity and operational triggers, account, gym, branch, staff, invitation, member and plan policies, selected grants and helpers, R1 acceptance and import functions, and FINAL-A persistence SQL into a fresh cluster. Auth identity is simulated per connection. It does not reconstruct the hosted Auth service, all production grants, Storage server, PostgREST, or customer data. Concurrency evidence comes from distinct connections with explicit wait detection. The run is not a hosted verification or a recovery rehearsal of the staging project.

From the V2 root in Windows PowerShell, point FINAL_B_PG_TOOLS at a separate temporary dependency directory with pg 8.23.1 and @embedded-postgres/windows-x64 19.0.0-beta.20. The local run used cached packages. Omit the install line when they are already available. The runner creates its own SCRAM-protected data directory under that path, connects only to loopback and stops the server in finally. Disposable files remain under the tools directory. It uses no project connection string.

```powershell
$env:FINAL_B_PG_TOOLS = Join-Path $env:TEMP 'gymapra-final-b-pg-tools'
npm.cmd install --offline --ignore-scripts --no-audit --no-fund --prefix $env:FINAL_B_PG_TOOLS @embedded-postgres/windows-x64@19.0.0-beta.20 pg@8.23.1
node tests/integration/final-b-local.mjs
node --test tests/integration/final-b-infrastructure.test.mjs
node node_modules/vitest/vitest.mjs run tests/unit
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js "app/app/*/staff/client.tsx" lib/actions/invitations.ts tests/unit/operational-sync-actions.test.ts "tests/integration/final-b-*.mjs"
Get-ChildItem tests/integration -Filter 'final-b-*.mjs' | ForEach-Object { node --check $_.FullName }
node --input-type=module -e "import {spawnSync} from 'node:child_process'; import {buildIsolatedChildEnv} from './tests/integration/sec05-storage-cleanup.mjs'; const env=buildIsolatedChildEnv({port:3227,supabaseUrl:'https://qlnixtidydervmkldiyw.supabase.co',anonKey:'offline-placeholder',serviceKey:'offline-placeholder'}); const r=spawnSync(process.execPath,['node_modules/next/dist/bin/next','build'],{env,stdio:'inherit',timeout:480000}); process.exit(r.status??1)"
git -c core.autocrlf=false diff --check
```

## Archived staging procedure

The staging run is complete. Do not reapply the migration. These instructions preserve execution and recovery details for reference.

1. Require specific approval for the staging migration and live fixtures. Confirm the staging project is `qlnixtidydervmkldiyw`, with SEC-03/04 and FINAL-A present. Preserve a recovery checkpoint and coordinate the application cutover. The old role editor depends on direct grants that this migration closes. Do not roll back by restoring broad grants.
2. Verify both hashes locally. Stop on any mismatch.

```powershell
$dir = '.\supabase\proposals\final-b'
Get-FileHash -Algorithm SHA256 -LiteralPath @(
  "$dir\20261218000003_final_b.sql",
  "$dir\20261218000004_final_b_verify_readonly.sql"
) | Format-List Path,Hash
```

3. In that project's SQL Editor run **only** file 1 once as the migration owner, including its transaction. Stop on any error. Run file 2 separately. Inspect every result set. Require 14 signature rows, four RLS tables, zero unexpected ACL rows, one passing identity and dependency row, six enabled FINAL-B triggers, two restrictive policies and three plan rows with NULL limits. Every boolean must be true. Missing or unexpected rows block progression. If the migration fails, roll back the open transaction before investigating. If post-commit verification fails, hold application cutover, preserve evidence and use the approved recovery checkpoint or a separately reviewed forward correction. Do not reapply this one-time migration.
4. Use the existing isolated `.env.staging.local` with `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_ROLE_KEY` and `CONFIRM_ISOLATED_TEST_PROJECT=YES_ISOLATED_TEST_DB`. Use a clean shell with no inherited TEST overrides. The runner checks the exact HTTPS staging origin and both JWT references, roles and expiry. It never starts Next, reads production dotenv files or follows redirects. Run once after separate authorization for live fixtures.

```powershell
$env:GYMAPRA_FINAL_B_APPROVED = 'YES_FINAL_B_STAGING'
try {
  node --env-file=.env.staging.local tests/integration/final-b-staging.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Stop and inspect the run marker and cleanup status.' }
} finally {
  Remove-Item Env:GYMAPRA_FINAL_B_APPROVED -ErrorAction SilentlyContinue
}
```

5. Require all five phases and a verified cleanup. The service client creates verified test identities, applies isolated test terms and overrides, creates the second fixture gym and branch, exercises privileged administration, reads persisted rows and performs cleanup. Authenticated clients execute onboarding, invitations, branch and member capacity races, import, pilot redemption and authorization denials. No browser, payment transport, live email delivery or WhatsApp sending is tested. Run the existing SMK-09 separately only with browser-run approval.
6. If interrupted, stop the runner and let in-flight requests finish. Check the exact run printed by the staging harness. Never delete by email pattern. This recovery command is for FINAL-B fixtures only. It needs the same isolated staging variables and must never overlap an active run.

```powershell
$run = Read-Host 'Exact final-b-UUID printed by the interrupted run'
node --env-file=.env.staging.local tests/integration/final-b-recover.mjs "--run=$run" --check
if ($LASTEXITCODE -ne 0) { throw 'Inspect ownership before continuing' }
```

After separate explicit approval for that exact run only

```powershell
$env:GYMAPRA_FINAL_B_CLEANUP_APPROVED = $run
try {
  node --env-file=.env.staging.local tests/integration/final-b-recover.mjs "--run=$run" --apply
  if ($LASTEXITCODE -ne 0) { throw 'Stop and inspect residual fixtures' }
} finally {
  Remove-Item Env:GYMAPRA_FINAL_B_CLEANUP_APPROVED -ErrorAction SilentlyContinue
}
node --env-file=.env.staging.local tests/integration/final-b-recover.mjs "--run=$run" --check
```

Require verifiedEmpty on apply and zero counts on reinspection. Missing ownership evidence or a conflicting marker requires manual reconciliation. Independent cleanup verification for the completed run is recorded above.

## FINAL-SEC handoff

[Staging Advisor inventory](FINAL-SEC-staging.json) preserves every returned finding, signature, observation and Supabase remediation URL. The connected project URL was confirmed as `https://qlnixtidydervmkldiyw.supabase.co`. This is pre-migration evidence. The snapshot has 44 findings, comprising 43 warnings and one informational entry. There were no missing rows against the returned category counts.

- [RLS enabled without a policy](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) covers `storage_orphans`. Check the intended internal-only boundary.
- [Anonymous executable SECURITY DEFINER functions](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable) covers two invitation token verification functions. Review minimal anonymous output separately from acceptance.
- [Authenticated executable SECURITY DEFINER functions](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) covers 41 signatures. Classify intentional RPCs and internal helpers individually. Blanket grants or revocations could break verified paths.

**Post-migration staging total for FINAL-SEC** — The owner reported 53 findings, comprising 48 warnings and 5 informational entries. The earlier JSON remains the pre-migration inventory. Collect the current item-level inventory in FINAL-SEC before attributing changes to specific objects.

The owner previously reported zero Advisor findings for the original production project. That observation establishes neither security nor schema parity. No production connection was used for these corrections. Include service-only RLS tables and new definer functions in FINAL-SEC review. General security remediation remains in FINAL-SEC and performance work stays in FINAL-PERF.

## File inventory

The checkpoint contains 39 files relative to FINAL-A. The existing shared cleanup helper, FINAL-A files and earlier mixed drafts are unchanged.


Tracked differences from the checkpoint

- `app/app/[gymId]/layout.tsx`
- `app/app/[gymId]/settings/page.tsx`
- `app/app/[gymId]/staff/client.tsx`
- `app/invite/staff/[token]/client.tsx`
- `app/onboarding/onboarding-form.tsx`
- `app/signup/page.tsx`
- `components/landing/landing-sections.tsx`
- `components/layout/workspace-plan-card.tsx`
- `components/settings/settings-view-client.tsx`
- `components/staff/invite-staff-modal.tsx`
- `lib/actions/auth.ts`
- `lib/actions/gym.ts`
- `lib/actions/invitations.ts`
- `lib/actions/onboarding.ts`
- `lib/auth/guard.ts`
- `lib/auth/password-policy.ts`
- `lib/auth/redirect.ts`
- `lib/auth/trial.ts`
- `lib/landing/landing-data.ts`
- `tests/smoke/workflows.spec.ts`
- `tests/unit/auth-actions-batch1.test.ts`
- `tests/unit/landing-ui.test.ts`
- `tests/unit/operational-sync-actions.test.ts`
- `tests/unit/pwa-manifest.test.ts`
- `tests/unit/sec06-persistence.test.ts`
- `tests/unit/setup-onboarding-modal.test.ts`
- `tests/unit/trial-state-machine.test.ts`

New files

- `supabase/proposals/final-b/FINAL-B-SCOPE.md`
- `supabase/proposals/final-b/FINAL-B.md`
- `supabase/proposals/final-b/FINAL-SEC-staging.json`
- `supabase/proposals/final-b/20261218000003_final_b.sql`
- `supabase/proposals/final-b/20261218000004_final_b_verify_readonly.sql`
- `tests/integration/final-b-staging.mjs`
- `tests/unit/final-b.test.ts`
- `tests/integration/final-b-local.mjs`
- `tests/integration/final-b-assertions.mjs`
- `tests/integration/final-b-cleanup.mjs`
- `tests/integration/final-b-recover.mjs`
- `tests/integration/final-b-infrastructure.test.mjs`
