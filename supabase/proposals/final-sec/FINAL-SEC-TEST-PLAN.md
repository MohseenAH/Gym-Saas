# FINAL-SEC acceptance and regression plan

**Design only** · No tests were executed during this review. T0 has a read-only baseline from the [RPC](FINAL-SEC-RPC-MATRIX.md) and [table](FINAL-SEC-RLS-MATRIX.md) inventories. Local and hosted behavior checks below are pending approval. Prior FINAL-A and FINAL-B passes remain historical evidence.

## Levels and execution controls

1. **Static and catalog** — pin the reviewed commit. Record exact signature, role, source, body match, definer owner, path, grants, inherited privileges, policy dependencies, trigger status and intended exception for every row. Compare effective grants before and after any future change. Validate complete output field lists and consumers in source.
2. **Disposable local PostgreSQL** — reconstruct applicable identity, operational, Storage dependency and FINAL-A/B contracts, including actual triggers, ACLs and RLS. Compare reconstructed objects with T0 before trusting results. Use separate sessions for concurrency, explicit lock barriers and bounded waits at READ COMMITTED. Test both committed orderings and rollback. Simulated request identities validate SQL logic only.
3. **Isolated hosted staging** — separate approval required. Restrict to `qlnixtidydervmkldiyw`, no production fallback. Use the existing project, environment and credential checks, verified fictional users and distinct run markers. Exercise the real API with the intended caller and fresh or already-issued sessions as specified. Verify positive controls with the same client configuration. Never expose service credentials, bearer tokens, raw links, grant codes or private objects in logs. No real messaging. Reserve administrative access for controlled setup, intended service-only paths, independent state verification and cleanup.
4. **Regression reuse** — `tests/integration/sec03-sec04-db-verification.mjs`, `sec05-storage-staging.mjs`, `sec06-persistence.mjs`, `final-b-local.mjs`, `final-b-staging.mjs` and `final-b-assertions.mjs` are starting points under `tests/integration/`. Reuse `tests/unit/sec02-authorization-foundation.test.ts`, `sec03-rls-and-rpc-security.test.ts`, `sec05-storage-lifecycle-and-auth.test.ts` and `final-b.test.ts`. Verify any changed legacy expectations explicitly. Do not substitute a smoke toast for a persisted assertion.

## Actor and data controls

Use two unrelated accounts with separate owners, one additional gym under the first account, two active branches and an archived branch. Keep branch-specific staff identities distinct from linked member identities. Include an eligible member, a transferred member, an unlinked identity, an inactive member, a suspended member, a member with only a future contract, a historical import with unknown balance and a current contract with known dues.

| Actor | Must succeed | Must remain denied or scoped |
| --- | --- | --- |
| Anonymous | Approved invitation preview only | Acceptance, member, staff, financial and commercial access |
| Authenticated without workspace | Own verified onboarding when eligible | Unrelated workspace data and protected tables |
| Linked member | Approved own reads and eligible self check-in | Another member, management, staff collection, privileged claim and role operations |
| Trainer | Assigned directory, eligibility, current avatar and manual attendance | Financial records, contact projection, avatar changes, overrides and expenses |
| Staff | Assigned enrollment, collection, assignment, renewal, attendance and approved dossier | Payment decisions, expense access, lifecycle management, reports and staff administration |
| Manager | Assigned operational management, expenses, decisions, override, import | Staff, owner and commercial powers or unassigned branches |
| Partner | Gym-wide operations and permitted lower-role staff management | Partner promotion, owner edits, owner-only import, branding or commercial control |
| Owner | Own gym operations, scoped staff administration, terms read, valid recipient pilot | Other account, direct term writes, privileged administration and arbitrary grant creation |
| Suspended, removed or unassigned | Only separately approved independent rights | No stale assignment, operational fallback or invitation-based restoration of revoked rights |
| Foreign identity | Same-role positive controls in its own gym | No staff role inherited across gyms solely from role name or shared account |
| Service | Only expected controlled management, verification and cleanup calls in this plan | No substitution for an ordinary user or assertion of human identity from an operator UUID |

## Regression matrix

| ID | Scope | Required evidence and pass conditions |
| --- | --- | --- |
| T0 | All 53 starting findings · static, local, hosted | Reconcile by rule, schema, function and identity arguments or table. Preserve two role findings per shared verifier until any approved change. Confirm no PUBLIC, unintended inherited or column privileges. Compare exact signatures, policy and body drift, trigger enablement and schema exposure. Every removal or new finding has an approved disposition. |
| T1 | N01/N02 and U42/U43 · local and hosted | Assert both pre-login and signed-in current preview paths on isolated valid, invalid, revoked, expired, accepted and rotated links. Success fields exactly valid, gym_name, type, role. Failure must match the approved generic invalid result. No recipient, ID, hash or branch list. Explicitly decide legacy type behavior. If alias retired, require effective denial for both roles and continued canonical success. Test page before and after sign-in. |
| T2 | Role helpers, U05–07, U12–20, U24, U28–30, U38 · local and hosted | Check self versus mismatched user identifiers wherever accepted. Separate target IDs from actor IDs. Verify branch, gym, absent assignment, null branch, archived history, role arrays fixed by consumers, directory field allowlist and shared profile policy. Confirm no recursion or broad results after relocation. Validate member and staff attendance, one row per member/day, reason-required override and today-only authorized undo. Test repeated follow-up event keys and immutable history. |
| T3 | U01/U02/U34/U41 · local and hosted | Match confirmed recipient, same gym, active assignments and inviter hierarchy. Reject wrong identity, self/owner edit, unauthorized partner change and stale links. Check status-only client updates. Exercise invite creation by distinct authorized inviters, concurrent acceptance, rotation, suspension, removal and loss of inviter authority. Check both orderings. Require one valid terminal state, no stale reactivation and failed replacement rollback. Recheck existing sessions after commit. |
| T4 | U09/U10/U25/U32/U46, R01–05 · local and hosted | Exactly one workspace and server-side 14-day trial on concurrent eligible retries. Reject unverified callers and roll back invalid bundled pilot. Verify owner terms only, controlled service administration and event replay, recipient, expiry, revocation and single redemption under contention. Inspect all five table ACLs and known-row browser denials. Verify account-wide capacity across gyms with isolated overrides, retained over-limit records, successful retry at capacity and no production policy values. |
| T5 | U03/U08/U22–23/U26–27/U30–31/U33/U39–40/U44–45 · local and hosted | Compare authorized and denied cases against the actor grid. Check amount, agreement, branch, actor, timestamps, status, date, verifier and evidence. Stable-key retries create one result. Changed payloads follow documented conflict rules. Exercise competing collection and verification, active and future renewals, rollback after membership insertion, one-time expense void, partial import with replay and unknown history. No fabricated opening balances, duplicate records, changed historical actors or silent zero reads. |
| T6 | U11/U21 and related reads and writes · decision gate | Record the approved expected row IDs and fields **before** testing. Compare active, inactive, suspended and unlinked member self-reads on all four policies. Distinguish status from contract expiry. For a same-gym transfer compare authorized old, new and dual-branch views, archived records, note visibility, old-contract collection and correct receipt totals. Use the direct table, projected RPC and actual member page. No out-of-scope data. If the permitted history is incomplete, require an explicit incomplete state or approved safe aggregate. No partial-to-zero conversion. |
| T7 | U04/U06/U35–37 and R04 · hosted Storage plus local reference checks | Confirm four retained private buckets. Verify current avatar read for assigned trainer and denial for foreign branch. Verify own profile only, owner logo, manager-scoped first receipt, immutable receipt on edit and void. Compare object presence, byte digest, attachment reference and ownership before and after denied writes, moves, deletes and stale replacements. Exercise competing replacement, removal and cleanup claim. No deletion of a referenced object. |
| T8 | All groups · hosted and reporting | Verify positive/negative counts by identity, signature and action, with separate failed and skipped lists. Verify only run-owned fixtures removed, no surviving Auth users, database records or objects, and four private buckets intact. Independently confirm cleanup. Preserve original errors, stop on cleanup failure and use the relevant guarded recovery process only with approval. Record final Advisor inventory, decisions and evidence version. |

## Denial and concurrency evidence

- Establish that the record exists and the permitted comparison request succeeds. Save independent state before the negative case. A denied read must return no protected fields or rows. For filtered lists compare the exact permitted set. An empty list alone is insufficient without a known positive control.
- An RPC must give its documented SQLSTATE or exact domain rejection. A policy-filtered operation may return zero rows only where expected, with explicit returned representation or count and unchanged independent state. Require 42501 for permission-denied contracts. If an endpoint is intentionally removed, confirm the exact catalog ACL and expected API behavior separately. A missing RPC never proves normal authorization.
- Reject generic errors, transport failures, timeouts, schema-cache drift, unexpected null responses, deadlocks and unexpected serialization failures. Confirm all relevant rows, links, counters, events, payments, stored content and attachments after denial. No automatic retry may hide a failed original attempt.
- Synchronize independent transactions, record which committed first and inspect final rows. A prior committed acceptance is distinct from a stale grant after revocation. A concurrent hosted run without evidence of overlap supplements, but cannot replace, deterministic local coverage.

## Release checklist

| Criterion | Required gate |
| --- | --- |
| 1 · complete classification | T0 accounts for all 53 and every later delta |
| 2 · tenant isolation | T2, T3, T5, T6 and T7 show zero unapproved rows or effects |
| 3 · commercial integrity | T4 proves zero unauthorized term changes |
| 4 · no escalation | T3 proves zero unauthorized role or branch grants |
| 5 · public preview | T1 has exact approved fields and no unauthorized acceptance |
| 6 · financial integrity | T5/T6 reconcile scoped records and totals with independent state |
| 7 · internal interfaces | T0/T2 confirm no unnecessary API path or an explicitly time-bounded compatibility exception |
| 8 · privileged boundaries | Each retained signature has a documented caller, authorization rule and passing positive and negative controls |
| 9 · compatibility | Applicable FINAL-A and FINAL-B scenarios pass, including recovery and cleanup, with no unexplained skips |
| 10 · residual findings | T8 records exact role/signature exceptions, rationale, accountable reviewer and recheck trigger |

No release sign-off with unresolved D items, unresolved C items, failed cleanup, missing controls or skipped mandatory cases.

## FINAL-SEC-B1 local evidence (18 December 2026)

Local evidence recorded on branch `ui/prelaunch-refinement` at checkpoint `dae1c997062aa86bf43627383348913332b9b2c3` using `tests/integration/final-sec-b1-local.mjs` (disposable PostgreSQL 19.0 loopback cluster) and `tests/unit/final-sec-b1.test.ts` (zero SQL, RLS, or production/staging changes):

- **T0 (Catalog & Matrix Reconciliation)**: All 46 distinct Advisor RPC signatures (48 total Advisor warnings: 32 A / 14 B / 0 C / 2 D), 6 private/service helpers, and all 5 policy-free tables (`account_limits`, `pilot_grants`, `plan_limits`, `storage_orphans`, `subscription_events`) verified against catalog `SECURITY DEFINER`, `search_path = ''`, `PUBLIC` revocation, role ACLs, and `42501` runtime denials on seeded rows.
- **T1 (`verify_invitation_token` / `verify_invitation_token_v2`)**: Confirmed `verify_invitation_token_v2` has zero callers across `app/`, `lib/`, `components/` while `verifyInvitationTokenAction` and `StaffInvitePage` use canonical `verify_invitation_token` pre-login and signed-in without PII leakage (`invitedEmail`/`invitedPhone` undefined). Both RPCs match on valid, expired, revoked, accepted, rotated, NULL/empty, and legacy `member` invite previews (decision pending on alias retirement and legacy member preview handling).
- **T6-A (`U11` Transferred Member Payment History — Decision Gate F1)**: Verified historical payment `branch_id` and `created_by` immutability, post-transfer `_compute_membership_due_locked` / overpayment denial (`22023`), idempotency replay/conflict (`23505`), cross-gym/role denials (`42501`), and owner/partner/dual-branch visibility. Reproduced confirmed current divergence after Branch A → Branch B transfer: `payments_select` restricts Branch B Manager to Branch B rows, `memberships_select` hides Branch A contracts from both Branch A Manager (via nested `members_select` RLS) and Branch B Manager (via `COALESCE(ms.branch_id, m.branch_id)`), whereas `get_member_payments_for_staff_v1` authorizes on `members.branch_id` (Branch B) and returns ALL historical gym payments & notes for that member (while denying old Branch A staff/manager).
- **T6-B (`U21` Inactive/Suspended Linked Member — Decision Gate F2)**: Verified `member_self_checkin_v1` rejects inactive/suspended/expired/future/unlinked/cross-member requests cleanly (`inactive`/`expired`/`upcoming`/`forbidden`), `plans_select` and `notices_select` enforce `m.status = 'active'`, `MemberPortalLayout` enforces `status = 'active'`, and mid-session suspension immediately revokes operational staff and member access. Confirmed `is_member_owner` currently lacks an `m.status = 'active'` condition across direct `members`, `memberships`, `payments`, and `attendance` `SELECT` policies (allowing inactive/suspended linked members direct own-row reads while denying other members).


---

## FINAL-SEC-P1-R1 local execution evidence

Local PostgreSQL 19.0, disposable loopback clusters and simulated JWT sessions. The earlier B1 findings describe the pre-P1 baseline. No database outside these clusters was used. [Recovery procedure](FINAL-SEC-REMEDIATION-PLAN.md)

| Review | Measured result |
| --- | --- |
| R01 | Passed. The inverse restored both prior functions and altered the existing policy in place. Function definitions, owner and ACLs, public and Storage policies and policy dependencies matched before and after commit. Baseline reads and forward replay passed. |
| R02 | Passed. Authorized member label retained. The UUID-derived display code remained identical after a phone change. The unrelated branch-only member was excluded. The projected identity remains personal data. |
| R03 | Passed. Two PostgreSQL backends used distinct payment keys. The observer confirmed the first session in the second session’s blocking PID list before commit. One ₹500 collection succeeded, the rival failed with the expected overpayment error and SQLSTATE 22023. Replay returned the winning payment ID. Exactly four ledger rows remained, comprising ₹1,000 partial, ₹500 paid twice with different IDs and ₹200 pending. Verified payments totaled ₹2,000 and dues were ₹0. |
| R04 | Passed. Ten transferred contracts matched the authoritative locked calculator for paid total, remaining dues, known state and original agreement fields. The matrix included paid, partial, pending, refunded and rejected entries, cent rounding, agreed price versus catalog, fallback price, opening paid, opening due precedence, zero floor and unknown history. The summary ran in a separate READ ONLY transaction. No shared calculation refactor or locking change was needed. |
| R05 | Database checks passed. Seven exact role contracts, inherited service access rejection, private namespace ACLs, no public predicate, one private policy dependency, four shared member-owner dependencies and four inline active-status policies checked. Four Storage SELECT policies were unchanged and exercised on local metadata. Owner plus suspended-member separation, existing staff access, stale sessions, unrelated IDs and unauthorized combinations passed. |

**Verification boundary** — The database guard rejected an explicitly exposed schema in a simulated PostgREST allowlist. No local HTTP PostgREST runtime was available. External exposed-schema settings, direct HTTP denial, real Auth cookies and object service behavior remain unverified. Before deployment require an independently verified exposed-schema list excluding `gymapra_p1_private`, a working authorized public RPC control, rejection of public predicate resolution and rejection of the private profile. Do not accept a generic failure. No hosted execution is authorized by this report.

### Candidate SHA-256

| File | Fingerprint |
| --- | --- |
| `20261218000005_final_sec_p1.sql` | `4AD8ABD54DDBF105FE65AF7DE3F09D3ED97F6561318A71A9F1E11BD76838960D` |
| `20261218000006_final_sec_p1_verify_readonly.sql` | `898C6A323750C8ED7E4CEFA1605535C8F7DD6A7386DE2C36AB1773DD9A9E4CD8` |

### Local regression commands

All three scripts exited successfully. B1 retained its four pre-P1 groups and FINAL-B retained eight groups. Vitest passed 544 tests in 67 files including the original 542. TypeScript and scoped ESLint passed.

```powershell
$env:FINAL_B_PG_TOOLS = Join-Path $env:TEMP 'gymapra-final-b-pg-tools'
node tests/integration/final-sec-p1-local.mjs
node tests/integration/final-sec-b1-local.mjs
node tests/integration/final-b-local.mjs
npm.cmd run test:unit -- --reporter=dot
npm.cmd run typecheck -- --incremental false
node_modules\.bin\eslint.cmd tests/integration/final-sec-p1-local.mjs tests/unit/final-sec-p1.test.ts --max-warnings 0
git diff --check
git diff --cached --check
```
