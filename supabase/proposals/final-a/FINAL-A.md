# GymApra V2 FINAL-A backend completion report

**VERIFIED ON STAGING** · `ui/prelaunch-refinement` · Supabase `qlnixtidydervmkldiyw`

## Closure evidence

The owner reported that live run `sec05-864d80de` passed **all five phases** of the FINAL-A integration harness. Independent staging MCP verification after cleanup found **zero remaining fixture records in all 22 inspected categories**. All four Storage buckets were retained and private.

| Bucket | State after cleanup |
| --- | --- |
| `gym-assets` | Private |
| `member-avatars` | Private |
| `profile-avatars` | Private |
| `expense-receipts` | Private |

This checkpoint records the supplied run and independent cleanup results. No live rerun or migration replay was needed for closure. Staging verification covers the integration paths exercised by `--final-a`. Browser interactions, manual recovery after interruption and production rollout remain outside that result.

## Scope and findings

| Area | Classification | Result |
| --- | --- | --- |
| SEC-05 Storage | VERIFIED ON STAGING | The previous deletion test required an error even when Storage returned an empty deletion. The harness checks both the physical object and the attachment row, compares byte hashes, detects reported removals and rejects unexpected network or permission errors. It checks all four private buckets, trainer read-only access, receipt immutability, concurrent replacements, stale removal and a refused cleanup claim against a live reference. |
| Storage recovery | AUTOMATIC CLEANUP VERIFIED ON STAGING | The pending-only unique index cannot support an unconditional PostgREST upsert. Fallback tracking inserts a pending record and tolerates unique conflicts. A zero-row physical delete needs a confirming lookup. Read errors stop orphan deletion. Recovery checks run markers, account ownership and linked gym IDs. Older fixtures without trusted app metadata require manual review. |
| Membership assignment and renewal | ALREADY COMPLETE | Existing per-member locking, overlap guards, date arithmetic, fees and unknown imported balances retained. |
| Membership changes | VERIFIED ON STAGING | Cancellation delegates to the locked SEC-04 RPC and stores the optional reason in the same transaction. Plan-change notes now include the submitted reason. Existing validity adjustments already include it. |
| Offers | VERIFIED ON STAGING | Server actions, shared PostgreSQL rows, branch and plan validation, scheduled dates, inclusive IST expiry, activation and soft removal. Batch 05-E limits changes to owners and partners. Managers and staff see currently valid offers only when authorized for the full explicit scope. Existing browser drafts are not automatically imported. |
| Attendance | VERIFIED ON STAGING | The five-argument atomic check-in requires a reason for grace and stores it with the verified actor. The four-argument entry remains for ordinary clients. Legacy overrides without reasons fail closed. Old rows retain unknown flags. A retry cannot replace the original reason. |
| Follow-ups | VERIFIED ON STAGING | Existing activity, state and script persistence retained. Failed reads and missing RPCs no longer create local-only success. Initiated calls and WhatsApp touches use an in-flight guard and retain retry keys during the component session. No external messages sent by tests. |
| Expense and payment ledger | ALREADY COMPLETE | Existing verification, rejection, idempotency, void and unknown-balance rules retained. |
| Receipt attribution | LOCAL COVERAGE | Ledger passes verified timestamps and authorized staff lookup results to both receipt paths. No historical actor or amount is synthesized. |
| Notices | VERIFIED ON STAGING | Existing scoped writes and member policies retained. Staff management capability aligned with staging's owner, partner and branch-manager write policies. Dashboard filtering includes branch, publication and exclusive expiry. |
| Workspace settings | ALREADY COMPLETE | Existing name, phone, email and address persistence retained. Logo and personal image integration covered by SEC-05. |
| Subscription work and automatic offer redemption | INTENTIONALLY DEFERRED | Separate concurrent draft changes include a pilot RPC and changes to gym actions. Exclude these from this release. Promotional limits are descriptive. No automatic repricing, historical adjustment or new billing behavior was authorized. |

## SQL fingerprints

SHA-256 values below cover the exact checkpoint files. Paths are relative to `supabase/proposals/`. The first and third SEC-05 files and the scoped SEC-06 persistence file contain the changes. The other three files are read-only checks.

| File | SHA-256 |
| --- | --- |
| `20261217000001_sec05_secure_storage_architecture.sql` | `3097AFF600C0FF7746A74D3B55D15C62795BA760C259C3DABE039877F8E55D33` |
| `20261217000002_sec05_verify_readonly.sql` | `6A20BCEE0213E6E056F4604AB37DEB454B5D5517D3090A078A61C0AF909712C2` |
| `20261217000003_sec05_r2_trainer_avatar_access.sql` | `C910B8D3D6611107F0E2A53B3ADF96189799D9BED37945FC0D5D5970F622578C` |
| `20261217000004_sec05_r2_verify_readonly.sql` | `33A993FB05C4F5E0AE6B63CFC67A1F0947AFA331524F0AC6F7B46E55EC37EEF8` |
| `final-a/20261218000001_sec06_persistence.sql` | `CF914BD3F5A3309C9BEAFA7275001763A531B5C2A354CDDF0D7E1A0C63EC144D` |
| `final-a/20261218000002_sec06_verify_readonly.sql` | `FA6D04415F70C7DD8E5FF15A86DC4EDB043CD551034C82137100637A78C7F9FA` |

Staging is complete. Do not replay the applied changes. The separate SEC-06 drafts in the parent directory include subscription changes and are excluded from this checkpoint. The older Batch 05-E proposal is superseded. Production remains deferred and requires a separate decision.

## Reproducing the checks

The following commands are for future verification from the v2 root. Use only the isolated staging credentials in `.env.staging.local`. The live runner builds a clean source copy and uses authenticated fixture sessions. Its privileged client handles setup, persisted-state checks, the protected orphan-claim check and cleanup.

```powershell
$dir = '.\supabase\proposals\final-a'
Get-FileHash -Algorithm SHA256 -LiteralPath @(
  "$dir\20261218000001_sec06_persistence.sql",
  "$dir\20261218000002_sec06_verify_readonly.sql"
) | Format-List Path,Hash

# Local only, no live fixtures
node tests/integration/sec05-storage-staging.mjs --local-build-check

# Only for a separately authorized staging rerun
$env:GYMAPRA_SEC05_APPROVED = 'YES_STAGING_STORAGE'
try {
  node --env-file=.env.staging.local tests/integration/sec05-storage-staging.mjs --final-a
  if ($LASTEXITCODE -ne 0) { throw 'Stop and inspect harness diagnostics and cleanup.' }
} finally {
  Remove-Item Env:GYMAPRA_SEC05_APPROVED -ErrorAction SilentlyContinue
}
```

For an interrupted run use `node --env-file=.env.staging.local tests/integration/sec05-recover.mjs --run=sec05-XXXXXXXX --check` with the actual printed marker. Recovery application requires separate owner approval. The SEC-05-only live command omits `--final-a` and uses the same approval gate.

## Local evidence and limits

- Staging MCP identity confirmed as qlnixtidydervmkldiyw. Connectivity returned 1, supabase_read_only_user, transaction_read_only on. Only read-only metadata queries were used. Verified four private bucket entries and the relevant RPC signatures.
- Targeted Vitest passed 254 tests across 28 files. The full unit run in the shared workspace before separating the draft changes recorded 519 passes and four failures across 64 files. One PWA test expects a viewport zoom restriction and three setup modal tests expect server-rendered onboarding content. These unrelated UI expectations are unresolved.
- TypeScript, scoped ESLint, four harness syntax checks, Git diff whitespace checks and 26 environment and cleanup tests passed. The production-mode Next build passed. The final isolated webpack production build, random loopback startup, unique probe and shutdown also passed. The first root build listed .env.local with explicit non-secret Supabase placeholders. Live checks use the isolated copy only.
- A temporary PGlite runtime passed 20 steps using a minimal schema, staging-derived functions and simulated identity. Its postflight returned seven true flags, four signatures and zero violations. The live integration result above is separate.
- The live entry point is `verifyFinalA`. The subscription RPC, its action change, draft SQL and related test cases remain outside this checkpoint.

## Checkpoint file inventory

The following paths are relative to the v2 workspace. The two SEC-06 test files contain only the scoped FINAL-A portions in this commit.

### Application and dependencies

- `app/api/storage/remove/route.ts`
- `app/api/storage/signed-url/route.ts`
- `app/api/storage/upload/route.ts`
- `app/app/[gymId]/attendance/page.tsx`
- `app/app/[gymId]/follow-ups/page.tsx`
- `app/app/[gymId]/layout.tsx`
- `app/app/[gymId]/members/[memberId]/page.tsx`
- `app/app/[gymId]/members/page.tsx`
- `app/app/[gymId]/memberships/page.tsx`
- `app/app/[gymId]/payments/page.tsx`
- `app/app/[gymId]/settings/page.tsx`
- `app/portal/[gymId]/dashboard/page.tsx`
- `components/attendance/attendance-dialogs.tsx`
- `components/attendance/staff-checkin-client.tsx`
- `components/expenses/expense-modals.tsx`
- `components/follow-ups/follow-ups-client.tsx`
- `components/layout/app-shell.tsx`
- `components/layout/shell-controls.tsx`
- `components/members/edit-member-modal.tsx`
- `components/members/quick-enroll-modal.tsx`
- `components/memberships/edit-offer-modal.tsx`
- `components/memberships/memberships-client.tsx`
- `components/memberships/offer-form-modal.tsx`
- `components/memberships/plans-manager-client.tsx`
- `components/payments/payments-ledger-client.tsx`
- `components/settings/settings-view-client.tsx`
- `components/ui/image-upload-field.tsx`
- `components/ui/private-storage-image.tsx`
- `lib/actions/attendance.ts`
- `lib/actions/expenses.ts`
- `lib/actions/follow-ups.ts`
- `lib/actions/members.ts`
- `lib/actions/memberships.ts`
- `lib/actions/offers.ts`
- `lib/auth/capabilities.ts`
- `lib/auth/guard.ts`
- `lib/members/avatar-storage.ts`
- `lib/storage/client-upload.ts`
- `lib/storage/constants.ts`
- `lib/storage/image-processor.ts`
- `lib/storage/lifecycle.ts`
- `lib/storage/orphans.ts`
- `lib/storage/private-urls.ts`
- `lib/supabase/service.ts`
- `lib/validations/notices.ts`
- `package-lock.json`
- `package.json`

### Verification

- `tests/integration/sec05-recover.mjs`
- `tests/integration/sec05-storage-cleanup.mjs`
- `tests/integration/sec05-storage-staging.mjs`
- `tests/integration/sec06-persistence.mjs`
- `tests/unit/member-profile-sync.test.ts`
- `tests/unit/sec05-harness-cleanup.test.ts`
- `tests/unit/sec05-image-processing.test.ts`
- `tests/unit/sec05-storage-lifecycle-and-auth.test.ts`
- `tests/unit/sec05-upload-components.test.ts`
- `tests/unit/sec05-upload-route.test.ts`
- `tests/unit/sec06-persistence.test.ts`

### SQL and closure report

- `supabase/proposals/20261217000001_sec05_secure_storage_architecture.sql`
- `supabase/proposals/20261217000002_sec05_verify_readonly.sql`
- `supabase/proposals/20261217000003_sec05_r2_trainer_avatar_access.sql`
- `supabase/proposals/20261217000004_sec05_r2_verify_readonly.sql`
- `supabase/proposals/final-a/20261218000001_sec06_persistence.sql`
- `supabase/proposals/final-a/20261218000002_sec06_verify_readonly.sql`
- `supabase/proposals/final-a/FINAL-A.md`
