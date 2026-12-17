# GymApra V2 — SEC-01: Authorization Contract & Security Implementation Preparation

**Date:** 2026-12-15  
**Mode:** Strictly Read-Only Architectural & Security Preparation (0 source, migration, dependency, or database mutations performed)  
**Target Directory:** `v2/`  
**Git Branch & HEAD:** `ui/prelaunch-refinement` @ `06fdd44`

---

## 1. Current Authorization Architecture & Repository Coordination

### 1.1 Repository Coordination Snapshot
- **Branch & Commit:** `ui/prelaunch-refinement` (`06fdd44`). Working tree contains extensive uncommitted changes across multiple parallel pre-launch tracks (preserve all unrelated work; do not commit, push, merge, or deploy).
- **Batch 01 / 01-A / 01-B Status (Auth & Public Website):**
  - Completed auth origin canonicalization (`https://gymapra.com` in `lib/auth/invitations.ts`), recovery-session confinement (`app/auth/callback/route.ts`, `lib/auth/recovery.ts`, `lib/supabase/middleware.ts`, `lib/actions/auth.ts`), login/signup/forgot/reset split UI (`components/auth/*`), and public Next.js landing integration (`app/page.tsx`, `components/landing/*`, dual-theme `gymapra_public_theme` isolated from `gymapra_theme` via `lib/themes/auth-themes.ts` and `app/layout.tsx`).
- **Quick Migration (`QM-01`) & Concurrent Payment/Enroll (`QM-02`) Status:**
  - `QM-01` introduced 11-column CSV/XLSX parsing (`lib/migration/spreadsheet.ts`, `components/members/bulk-import-modal.tsx`), strict fail-closed access helpers (`lib/auth/migration-access.ts`), migration schema columns (`supabase/migrations/20261214000001_quick_migration_schema.sql`), and atomic `public.quick_import_members_v1` RPC (`supabase/migrations/20261214000002_quick_migration_rpc.sql`) with verification SQL (`supabase/03_verify_quick_migration.sql`) and isolated integration test (`tests/integration/quick-migration.isolated.test.ts`).
  - Concurrent `QM-02` updates (`lib/actions/members.ts`, `lib/actions/memberships.ts`, `lib/actions/payments.ts`, `lib/utils/membership-dues.ts`, candidate SQL `supabase/migrations/20261215000001_qm02_payment_idempotency_and_enroll_concurrency.sql`, `supabase/04_verify_qm02.sql`, `tests/unit/qm02-regression.test.ts`) migrated `quickEnrollMemberAction` to `quick_enroll_member_v1`, removed `memberships.pending_dues`, added `payments.idempotency_key`, and persisted `agreed_fee`.
  - **Current Concurrent Tree State:** Unrelated concurrent edits leave `tsc --noEmit` failing (`TS2353` on `discount` in `tests/unit/qm02-regression.test.ts:303`), ESLint failing on concurrent `tests/unit/qm02-regression.test.ts` + unused `HEADER_KEY_BY_FIELD` (`lib/actions/members.ts:17`) + pre-existing lint errors, and `vitest run tests/unit` failing in `tests/unit/qm02-regression.test.ts` (2), `tests/unit/setup-onboarding-modal.test.ts` (3), and `tests/unit/pwa-manifest.test.ts` (1).
- **Shared High-Overlap Files Requiring Coordination Before SEC-01 Edits:**
  `lib/actions/members.ts`, `lib/actions/memberships.ts`, `lib/actions/payments.ts`, `lib/actions/attendance.ts`, `components/members/bulk-import-modal.tsx`, `components/members/member-profile-client.tsx`, `components/payments/record-payment-modal.tsx`, `components/portal/pay-dues-modal.tsx`, and SSR pages under `app/app/[gymId]/{attendance,dashboard,follow-ups,members,members/[memberId],memberships,payments,reports}/page.tsx`.
- **Schema Artifact Anomaly:** **`v2/gymapra_live_schema.sql` is 0 bytes (empty).** The only `pg_dump` export present on disk is **`v2/supabase_schema.sql`** (`1,844` lines, dated `2026-11-20`). Significant drift exists between `v2/supabase_schema.sql`, `v2/supabase/master_schema.sql`, `v2/supabase/fix_rls_recursion.sql`, and local files in `v2/supabase/migrations/`.

### 1.2 Current Application Authorization Layers
1. **Middleware (`v2/proxy.ts:1-12` -> `v2/lib/supabase/middleware.ts:1-194`):**
   - Strips incoming `x-verified-user` (`L11-13`), validates JWT claims via `supabase.auth.getClaims()` (`L106`), forwards `x-verified-user`, enforces recovery-session confinement (`isRecoveryOnlySession`, `L137-175`), and persists `gymapra_last_gym_id` (`L184-191`). Does **not** verify DB `gym_users.status`, roles, or branch access.
2. **Role & Capability Definitions (`v2/lib/auth/roles.ts:1-51`, `v2/lib/auth/capabilities.ts:1-88`):**
   - `StaffRole` hierarchy: `owner (50) > partner (40) > manager (30) > staff (20) > trainer (10)`.
   - `ROLE_CAPABILITIES`: `owner` (17), `partner` (14; omits `settings:manage`, `billing:manage`, `branches:manage`), `manager` (10; includes `payments:record`, `payments:manage`, `expenses:manage`, `reports:view`, **omits `financial:view`**, `staff:manage`, `invitations:manage`, `plans:manage`), `staff` (7; includes `members:manage`, `memberships:manage`, `payments:record`, `attendance:record`, `notices:manage`), `trainer` (3; `members:view`, `attendance:record`, `notices:view`).
   - Member portal users do not occupy `gym_users`; they authenticate via `members.user_id = auth.uid()`.
3. **Gym & Branch Guard (`v2/lib/auth/guard.ts:77-329`, `v2/lib/auth/branch-context.ts:14-116`):**
   - `getCachedGymAuthContext(gymId)`: resolves `gyms`, `gym_users` (+ nested `user_branch_access`), active `branches` (`.eq("is_active", true)`), own `profiles`, and `accounts` (`owner_id = user.id`).
   - Account owners (`accounts.owner_id === user.id`) are forced to `role = "owner"` (`L193-195`) even without an active `gym_users` row (or if their `gym_users.status !== "active"`).
   - If `branches.length === 0`, attempts client `branches.insert` or injects synthetic non-UUID `default-${gymId}` (`L209-237`).
   - **Fail-open fallback (`L251-256`):** Non-owners/non-partners (`manager`, `staff`, `trainer`) with empty `user_branch_access` (or only archived branches) are granted **all active branches in the gym**.
   - `resolveBranchContext` (`branch-context.ts:25`): Allows `"All Branches"` (`canSelectAll`) for `owner`, `partner`, `manager`.
4. **Quick Migration Guard (`v2/lib/auth/migration-access.ts:9-71`):**
   - Requires active `gym_users` row with `role IN ('owner', 'manager')` (`partner`, `staff`, `trainer`, and `accounts.owner_id` without active `gym_users` row are denied).
   - Bypasses `guard.ts` fallback: managers strictly receive branches in `user_branch_access` (`[]` -> fail closed).
5. **Subscription / Trial State (`v2/lib/auth/trial.ts:1-63`):**
   - `evaluateAccountAccess` hardcodes `allowed: true` (no lockout/feature gating). UI banners show 60-day pilot copy (`DEFAULT_TRIAL_DAYS = 60`), contradicting DB default `14 days`.
6. **Database Enforcement (`v2/supabase_schema.sql`):**
   - Deployed Nov 20 dump has 14 tables, all RLS-enabled, 44 policies (`TO authenticated`), and 14 `SECURITY DEFINER` functions (`REVOKE FROM PUBLIC`, `SET search_path`).
   - Policies gate almost exclusively on `has_branch_access(branch_id, uid)`, `is_gym_staff(gym_id, uid)`, or `is_gym_owner(gym_id, uid)` (where `is_gym_owner` includes `'partner'`). There is **no role-capability differentiation between `manager`, `staff`, and `trainer` in RLS**.

---

## 2. Actual vs. Proposed Permission Matrix

*Legend: **R** = Read, **C** = Create, **U** = Update, **D** = Delete, **E** = Export, **Fin** = Financial Visibility, **Corr** = Financial/Contract Corrections, **Br** = Branch Scope. **Discrepancy** highlights where UI, Server Actions, or DB RLS diverge.*

### 2.1 Operational Modules Matrix (Current UI / Action / DB vs. Proposed SEC-01)

| Module | Role | Current UI | Current Server Actions | Current DB Policy (`supabase_schema.sql`) | Proposed SEC-01 Contract |
|---|---|---|---|---|---|
| **Dashboard** | `owner` | R, Fin, All Br | Context `guard.ts` (fallback risk if inactive owner) | Via branch/gym SELECT | R, Fin, All Br |
| | `partner` | R, Fin, All Br | Same | Same | R, Fin, All Br |
| | `manager` | R, Fin (`payments:record` leak), All Br | Fail-open if 0 `uba` rows (`guard.ts:252`) | Branch-scoped (`has_branch_access` fail-closed) | **R, Assigned Br only**; Fin ONLY if `financial:view` approved (default: **No Fin** per `capabilities.ts`) |
| | `staff` | **R, Fin shown (`dashboard/page.tsx:82`)** | Fail-open if 0 `uba` rows | Branch-scoped | **R (Operational counts only), Assigned Br only, NO Fin** |
| | `trainer` | R (no Fin) | Fail-open if 0 `uba` rows | Branch-scoped | **R (Attendance/own operational counts), Assigned Br only, NO Fin** |
| | `member` | Portal own summary (multi-gym `.single()` bug) | Redirected from staff app | `members_select`, `memberships_select`, `payments_select` | Portal own gym/member data only (`gym_id`-scoped) |
| **Members (`/members`, `/members/[id]`)** | `owner` | R/C/U (no D UI) | `quickEnroll`, `updateMemberAction`, Quick Import | `members_{select,insert,update,delete}` | R/C/U, All Br; **NO hard Delete** (use `status = 'inactive'`/`'archived'`; purge owner-RPC only if approved) |
| | `partner` | R/C/U (no Import) | `quickEnroll`, `updateMember` | Full CRUD via `has_branch_access` | R/C/U, All Br; NO hard Delete |
| | `manager` | R/C/U, Fin, Import | `updateMember` omits existing `gymId`/branch check | Full CRUD (`members_delete` too) | R/C/U, **Assigned Br only** (D blocked; Fin aligned to policy) |
| | `staff` | R/C/U, Fin dues | `updateMember` omits existing `gymId`/branch check | Full CRUD (`members_delete` too) | R/C/U (**Operational + due status if collecting, no ledger analytics**), **Assigned Br only**, D blocked |
| | `trainer` | **P0 LEAK:** `/members/[id]` renders **`totalPaid`, `outstandingDues`, full payments & receipts** | C/U blocked (`members:manage`) | **P0 LEAK:** `members_*` allows full R/C/U/D! | **R (Directory/Attendance status only), NO Fin/payments/receipts, NO C/U/D, Assigned Br only** |
| | `member` | R own profile | Self-read only | **P0 LEAK:** `members_update` allows U on **any column** (`status`, `branch_id`, `gym_id`)! | **R own row only; D blocked; U blocked (or restricted via RPC to safe contact/avatar fields only, zero status/branch/gym mutation)** |
| **Quick Migration** | `owner` | Preview + Import (All Br) | Active `gym_users` owner only | `quick_import_members_v1` (SECURITY DEFINER) | Active `owner` (resolve `accounts.owner_id` sync); All Br; Create `members` + historical `memberships` (no `payments`/plans) |
| | `partner` | Hidden | Denied (`migration-access.ts`) | Denied (`42501`) | Denied (or Owner approval if Partner permitted) |
| | `manager` | Preview + Import + **Plan prices & opening balances** | Branch-mapped only; preview uses RLS (`misses cross-branch phone dupes`) | Branch-mapped only (`42501` if 0 `uba`) | Assigned Br only (**requires owner sign-off on opening financial amounts**; add `SECURITY DEFINER` duplicate check or document commit-stage scope) |
| | `staff` / `trainer` | **`HelpSupportModal` shows 11-col templates to `staff`** | Denied | Denied (`42501`) | Strictly Denied (also hide migration template UI from `staff`) |
| **Memberships & Plans** | `owner` | Full R/C/U/D (`plans`), Assign/Renew/Manage | `plans.ts`, `memberships.ts`, `renewMembershipAction` | `plans_*`, `memberships_*` (full CRUD) | Full R/C/U, Plan archive/versioning (`deletePlan` only if 0 refs), All Br |
| | `partner` | Same as `owner` | Same (`plans:manage` + `memberships:manage`) | Same | Same |
| | `manager` | Read + Assign/Renew/Cancel/Freeze (sees prices) | **`manageMembershipAction` omits `targetBranchId`, `change_plan` crosses gyms, double-adds freeze days** | **`plans_*` lets `manager` C/U/D plans directly!** | R/C/U/Corr on contracts in **Assigned Br only** (atomic RPCs, valid transitions only); **NO plan C/U/D** |
| | `staff` | Assign/Renew/Freeze/Cancel (sees prices) | `manageMembershipAction` lacks branch check & allows `cancel` | **`plans_*` & `memberships_delete` allow `staff` full C/U/D!** | R/C/U (Assign/Renew in **Assigned Br only**); **Freeze/Cancel/Price-override restricted to Management (`manager+`) unless approved**; NO plan C/U/D; NO D |
| | `trainer` | **P0 LEAK:** Renders **`planPrice`, `totalPaid`, `totalDue`** | Blocked | **P0 LEAK:** `plans_*` & `memberships_*` grant full C/U/D! | **R plan name/status only, NO Fin/prices, NO C/U/D, Assigned Br** |
| | `member` | R own plan | Read-only | `memberships_select`, `plans_select` | R own memberships + active plans of **own branch only** |
| **Payments & Receipts** | `owner` | R/C/Verify/Receipt (no Delete UI) | `recordPayment`, `verifyPayment` | `payments_{select,insert,update,delete}` | R/C/Verify/Refund-reversal (no hard `DELETE`), **All Br**, Fin visible |
| | `partner` | Same | Same | Same | Same |
| | `manager` | R/C/Verify/Receipt | `verifyPayment` omits branch check & CAS; `recordPayment` skips `dues=0` cap | Same | **Aligned to `payments:manage` + Assigned Br** (unless `financial:view` withheld -> decide Ledger vs Record visibility) |
| | `staff` | **P0 LEAK:** UI renders **Verify (Approve/Reject) drawer**! | **`verifyPaymentAction` checks `payments:record` instead of `payments:manage`**; trusts `paymentStatus` enum (`refunded`/`rejected`) | **P0 LEAK:** `payments_*` grants `staff` full **SELECT/INSERT/UPDATE/DELETE**! | **C manual `paid`/`partial` cash/UPI collection ONLY (`currentDue > 0` enforced, server sets status); R limited to own branch collection summary; NO Verify/Reject/Refund/Update/Delete (`payments:manage` required)** |
| | `trainer` | Hidden (`/payments` redirects) | Blocked (`payments:record`) | **P0 LEAK:** `payments_*` grants `trainer` full **SELECT/INSERT/UPDATE/DELETE**! | **ZERO access (No R/C/U/D/Fin/Corr)** |
| | `member` | R own payments + Pay UPI modal | `submitMemberUpiPayment` ignores branch/gym/`dues=0` | `payments_select`; (`20261101` `insert_pending` lacks contract/branch bind; absent in Nov 20 dump) | **R own payments; C `pending` UPI ONLY bound via RPC/RLS to active own `member_id`, `branch_id`, `gym_id`, `membership_id`, and `0 < amount <= currentDue`; NO U/D** |
| **Expenses** | `owner` | R/C/U/D, All Br | `expenses.ts` | `expenses_staff_all` (`ALL`) | R/C/U/Corr, All Br (no hard D -> archive/void preferred; owner-only purge if needed) |
| | `partner` | Same | Same | Same | Same |
| | `manager` | R/C/U/D (`expenses:manage`) | `update`/`delete` lack existing expense `branch_id` check | `expenses_staff_all` | R/C/U (**Assigned Br only**), no cross-branch move, D owner/partner or void |
| | `staff` / `trainer` | Redirected | Blocked | **P0 LEAK:** `expenses_staff_all` grants full **R/C/U/D**! | **ZERO access (No R/C/U/D/Fin)** |
| **Attendance** | `owner` | R/C/Override/Undo | `staffCheckIn`, `undoCheckIn` | `attendance_{select,insert,update,delete}` | R/C/Override/Undo (today/same-gym/branch-verified), All Br |
| | `partner` | Same | Same | Same | Same |
| | `manager` | R/C/Override/Undo | `undoCheckIn` lacks gym/branch/date checks | `attendance_*` | R/C/Override/Undo (**Assigned Br only**, same-day/gym-checked) |
| | `staff` | **Shows Undo button** | `undoCheckIn` has **NO gym/branch/role/date checks** (`DELETE` any ID) | `attendance_*` | R/C in **Assigned Br only**; Undo same-day only or Manager+ (server-enforced gym+branch+date) |
| | `trainer` | **Shows Undo button**; page reads **all global `profiles`** | Same (`undoCheckIn` deletes any ID!) | `attendance_*` | R/C in **Assigned Br only**; **NO Undo/Delete/Override** |
| | `member` | Self check-in button | `memberSelfCheckIn` (validates active plan) | `attendance_insert` (`supabase_schema.sql` omits active plan check; `20261015` omitted branch check!) | R own attendance; **C today's check-in only if `member.status = 'active'` AND active unexpired `membership` exists in own `branch_id`**; NO U/D |
| **Follow-ups (`/follow-ups`)** | `owner`..`staff` | R + Quick Pay/Renew | Delegated actions | Uses `members`, `memberships`, `payments` | Operational follow-up queue for Assigned Br (Fin shown only per role) |
| | `trainer` | **P0 LEAK:** Sees `pendingTotal` KPI & per-member `dueAmount`/`totalPaid` | N/A (`members:view`) | `payments_select` via `has_branch_access` | **NO Fin amounts / payment metrics** (or block `trainer` from `/follow-ups` completely) |
| **Reports (`/reports`)** | `owner` / `partner` | All tabs + CSV/Print | Guarded by `reports:view` + `financial:view` | Base table RLS | Operational + Financial R/E, All Br |
| | `manager` | **Blocked from Financial tab/export** (needs `financial:view`) | `reports/page.tsx:47` blocks Fin queries | Base table `payments`/`expenses` RLS exposes Fin! | Align `capabilities.ts` (`manager` either gets Fin in Reports + branch-scoped DB, OR loses `payments:manage`/`expenses:manage` Fin access — **Owner Decision**) |
| | `staff` / `trainer` / `member` | Blocked | Blocked | Base tables exposed for staff/trainer | **ZERO Reports access / NO Fin export** |
| **Branches (`/branches`)** | `owner` | R/C/U (archived hidden by `guard.ts:110`) | `branches.ts` (`branches:manage`, writes missing `branches.phone`) | `branches_*` (`is_gym_owner`) | R/C/U (incl. archived restore), All Br; **NO hard Delete** (`ON DELETE CASCADE` hazard) |
| | `partner` | Read-only | Blocked (`branches:manage`) | **P1 DRIFT:** `is_gym_owner` lets `partner` **C/U/D `branches` directly!** | R All Br; **C/U/D blocked in RLS** (unless Owner approves Partner branch management) |
| | `manager` | **All gym branches shown** | Blocked (`branches:manage`) | `branches_select` allows all gym branches | **R Assigned Br only** (or block `/branches` management page) |
| | `staff` / `trainer` | **P0 LEAK:** Direct URL `/branches` exposes all branches & counts! | Blocked | `branches_select` (`is_gym_staff`) | **Blocked from `/branches` page**; DB R limited to Assigned Br (`member` -> own branch) |
| **Staff & Invites (`/staff`)** | `owner` | Full R/Invite/Role/Status | `invitations.ts` (`deleteStaffMemberAction` unused) | `gym_users_*`, `invitations_owner_all` (`is_gym_owner`), `user_branch_access_*` | Full R/Invite/Role/Status/Branch assignment (keep >=1 active owner; atomic `accept_invitation`; revoke pending invites on suspend); NO hard `DELETE` on `gym_users` (soft deactivate) |
| | `partner` | Restricted (`role < partner`) | `canAssignRole` blocks `partner`/`owner` | **P0 LEAK:** `is_gym_owner` includes `partner` -> can **C/U/D `owner` rows, promote self to `owner`, edit own `user_branch_access`!** | Strict hierarchy check in **BOTH** Actions and RLS/RPC (`role = 'owner'` required for `owner`/`partner` mutations, or owner-only RPCs) |
| | `manager` | **P0 LEAK:** Direct `/staff` exposes staff PII & invites! | Blocked | `gym_users_select` allows R; `invitations_owner_all` blocks R/C | **Blocked from `/staff` page & `invitations` table** (or branch staff roster read-only without PII/invites if approved) |
| | `staff` | **P0 LEAK:** `/staff` exposes staff PII & invites! | **`createMemberInvitation` (`members:manage`) conflicts with `invitations_owner_all`** | `invitations_owner_all` blocks `staff` member invites; `master_schema` exposes to `trainer`! | **Blocked from `/staff` page & staff invites**; member portal invites via **scoped Server Action / `SECURITY DEFINER` RPC** bound to `members:manage` + Assigned Br |
| | `trainer` | **P0 LEAK:** `/staff` exposes staff PII & invites! | Blocked | `master_schema` gives `trainer` full `invitations` CRUD! | **Blocked from `/staff` & `invitations`**; R only own `gym_users` / co-worker display names if required |
| **Notices (`/notices`)** | `owner` / `partner` | R/C/U/D | `notices.ts` | `notices_*` (`is_gym_staff`) | R/C/U/D gym-wide or branch-scoped |
| | `manager` / `staff` | R/C/U/D | **Allows `branchId = null` gym-wide; toggle/delete omit branch check** | `notices_*` (`is_gym_staff`, zero branch scope!) | R own-branch + gym-wide; **C/U/D ONLY on own Assigned Br** (`branch_id IS NULL` restricted to `owner`/`partner`) |
| | `trainer` | **P0 LEAK:** UI renders **Create, Archive, Delete** to `trainer`! | Blocked (`notices:manage`) | **P0 LEAK:** `notices_*` (`is_gym_staff`) allows `trainer` full CRUD! | **R only** (gym-wide + Assigned Br active notices); **NO C/U/D in UI or DB** |
| **Settings & Subscriptions (`/settings`)** | `owner` | R/U gym + **Redeem Pilot Code (`+60d pro`)** | `updateGymProfile`, `redeemPilotCode`, `completeOnboarding` | **P0 LEAK:** `accounts_owner_all` (`ALL`) lets owner **update `subscription_tier`/`trial_ends_at` or `DELETE` account!** | R/U safe gym profile columns (`name`, `phone`, branding); **Zero client `INSERT/UPDATE/DELETE` on `accounts.subscription_tier`, `trial_ends_at`, `grace_period_ends_at`** (`service_role` / billing webhook only); Pilot redemption atomic single-use server RPC; NO `DELETE` on `accounts` or `gyms` |
| | `partner`..`member` | Redirected from `/settings` | Blocked | `accounts` blocked (`owner_id`), `gyms_update` owner only | **ZERO Settings/Subscription mutation access** |
| **User Profiles (`profiles`)** | All Authenticated | Used in attendance/staff/payments lookups | Direct `.from("profiles")` | **P0 LEAK:** `profiles_select` (`auth.uid() IS NOT NULL`) exposes **all platform users' `full_name`, `phone`, `avatar_url`**! | **R own `id = auth.uid()` OR same-gym coworkers** (covering `gym_users` + `accounts.owner_id` via `SECURITY DEFINER` non-recursive helper); `U`/`I` strictly `id = auth.uid()`; NO `D` |

---

## 3. Verified Security Findings (Revalidated Against Current Evidence)

| # | Concern | Status | Evidence & Impact |
|---|---|---|---|
| 1 | **Fail-open branch access when non-owner has 0 assigned branches** | **Unresolved** *(Resolved for Quick Migration only)* | `lib/auth/guard.ts:251-256` (`if (accessibleBranches.length === 0)` grants all active branches); `app/[gymId]/layout.tsx:43`, `branches/page.tsx:93-98`, `attendance/page.tsx:107-110`, `staff/page.tsx:38-40`, `expenses/page.tsx:62-65`, `expenses/all/page.tsx:62-65` repeat fallback. Pages also skip branch filter when `effectiveBranchIds.length === 0`. Resolved only in `lib/auth/migration-access.ts:38-46` and SQL `has_branch_access`. |
| 2 | **Cross-gym & cross-branch access** | **Verified / Unresolved** | **SQL Cross-Gym Oracle:** `public.get_member_branch_id(uuid)` (`supabase_schema.sql:224-229`) has **zero auth check** and leaks any gym's member `branch_id` to any `authenticated` user. `has_branch_access`, `is_gym_owner`, `is_gym_staff`, `is_member_owner` (`:235-319`) accept caller-supplied `p_user_id`, exposing cross-user membership probing.<br>**Cross-Branch Actions:** `updateMemberAction`, `renewMembershipAction`, `assignMembershipAction`, `manageMembershipAction` (`change_plan` crosses gyms too!), `undoCheckInAction`, `updateExpenseAction`, `deleteExpenseAction`, `verifyPaymentAction`, `submitMemberUpiPaymentAction`, `createNoticeAction`/`toggleNoticeAction`/`deleteNoticeAction`, and `staffCheckInAction` omit source record gym/branch verification. SQL `sync_*` triggers (`:325-351`) only populate `IF NEW.gym_id IS NULL`, trusting client-supplied mismatches. |
| 3 | **Broad database write permissions** | **Verified / Unresolved** | `payments`, `expenses`, `membership_plans`, `members`, `memberships`, `attendance` allow `INSERT/UPDATE/DELETE` via `has_branch_access` (`supabase_schema.sql:1211-1395`), letting `trainer` & `staff` delete revenue/expense ledgers or edit plans/members directly via SDK. `notices_*` uses `is_gym_staff` (`:1343-1359`), letting `trainer` mutate notices. `is_gym_owner` includes `'partner'` (`:273-289`), letting `partner` mutate `branches`, `gym_users` (`owner` rows!), and `user_branch_access`. All 14 tables carry `GRANT ALL TO anon` (`:1701-1781`); local migrations omit `TO authenticated`. |
| 4 | **Unauthorized subscription tier / trial modification** | **Verified / Unresolved** | `accounts_owner_all` (`supabase_schema.sql:1204`) lets owners update `subscription_tier` / `trial_ends_at` directly via SDK. `lib/actions/gym.ts:104-158` (`redeemPilotCodeAction`) grants unlimited `+60d pro` renewals via 4 hardcoded static strings (`PILOT60`, `GYMAPRA60`, `PILOT-2026`, `EARLY-ACCESS`); `lib/actions/onboarding.ts:72-86` overwrites `accounts` with `pro`/`+60d` (while `create_owner_account` sets `starter`/`+14d`); `lib/auth/trial.ts:26` sets `allowed: true`. |
| 5 | **Staff invitation identity matching** | **Verified / Unresolved** | `public.accept_invitation` (`supabase_schema.sql:64`) reads `v_user_email` and never compares it to `v_inv.email`. `invitations.ts:86-102,163-173` drops `phone` and generates fake `@wa.invite` emails. `app/invite/*/client.tsx` immediately accepts tokens under whatever existing browser session is signed in, ignoring `v_inv.type`. |
| 6 | **Invitation replay & concurrent acceptance** | **Verified / Unresolved** | `accept_invitation` queries `invitations` without `FOR UPDATE` and updates status without `AND status = 'pending'` (`supabase_schema.sql:66-70,88,111`), permitting concurrent acceptance race. Claiming a member (`:82-86`) lacks `AND user_id IS NULL` (overwrites claimed member accounts!). Staff `ON CONFLICT (gym_id, user_id) DO UPDATE` (`:96-99`) can reactivate `'suspended'` staff or downgrade an `'owner'`, leaves stale `user_branch_access` rows, and skips `branches.gym_id = v_inv.gym_id` verification. `toggleStaffStatusAction` does not revoke pending invites. |
| 7 | **Excessive profile visibility** | **Verified / Unresolved** | `profiles_select` (`supabase_schema.sql:1406`) and `profiles_select_authenticated` (`20261015000001:156`) grant global `SELECT` across all platform users (`id`, `full_name`, `phone`, `avatar_url`). `app/app/[gymId]/attendance/page.tsx:95-97` queries `.from("profiles")` with no filter. `/branches` & `/staff` pages lack server capability guards, exposing staff/branch lists to `staff` & `trainer`. |
| 8 | **Member self-update permissions** | **Verified / Unresolved** | `members_update` (`supabase_schema.sql:1314`) / `members_own_update` (`master_schema.sql:675`) grant unrestricted `UPDATE` where `user_id = auth.uid()`. A portal member can self-reactivate (`status = 'active'`) or change `branch_id`/`gym_id` to hijack read access (`branches_select`, `gyms_select`, `plans_select`, `notices_select`) of another gym! Also, `attendance_member_insert_own` in `20261015000001:235-239` dropped `status='active'` and `branch_id` match (restored in `supabase_schema.sql:1215`, though still lacking active `memberships` check); `payments_member_insert_pending` (`20261101000001`) lacks branch/gym/membership binding. |
| 9 | **Financial record deletion & cascading deletion** | **Verified / Unresolved** | Direct SQL `DELETE` allowed on `payments`, `memberships`, `expenses`, `members`, `branches`, `accounts`. Foreign keys (`supabase_schema.sql:1031-1198`) define `ON DELETE CASCADE` along `accounts -> gyms -> branches -> members -> (payments, memberships, attendance)` and `branches/gyms -> expenses`, meaning a single branch/member/account delete silently wipes financial ledgers (`memberships -> payments` is `ON DELETE SET NULL`, orphaning payment records). In TS, `deleteExpenseAction` hard-deletes expenses and `undoCheckInAction` hard-deletes attendance without gym/branch verification. |
| 10 | **`SECURITY DEFINER` function exposure** | **Verified / Partial Requires Live DB Evidence** | `supabase_schema.sql`: all 14 functions run as `postgres` (`SECURITY DEFINER`, `REVOKE FROM PUBLIC`, `SET search_path`), with `verify_invitation_token(_v2)` exposed to `anon`. **However**, `get_member_branch_id` has zero auth check, `has_branch_access`/`is_gym_*`/`is_member_owner` expose `p_user_id` probing, `accept_invitation` has identity/race/escalation bugs, and local `master_schema.sql:782` + `20260922*`/`20261015*` omit `REVOKE FROM PUBLIC` / `SET search_path`. Quick Migration RPCs (`20261214000002`, `20261215000001`) use `SET search_path = ''` and strict auth, but live deployment is unverified. |
| 11 | **Direct Supabase API access bypassing app checks** | **Verified / Unresolved** | Every operational mismatch above (`trainer` financial read/write, `staff` verifying/deleting payments, `partner` modifying `owner` rows or `branches`, `owner` forging `subscription_tier`, `member` reassigning `branch_id` or `status`, global `profiles` dump, `get_member_branch_id` enumeration) is directly callable via browser anon key + JWT against PostgREST/RPC. |
| 12 | **Quick Migration permission boundaries** | **Partially Resolved / Requires Live DB Evidence** | `lib/auth/migration-access.ts` + `quick_import_members_v1` enforce fail-closed active `owner` / branch-mapped `manager` (`42501` in SQL, no payments/plans created, advisory lock, 500-row / 950KB bounds). Residual items: `manager` lacks `financial:view`/`plans:manage` yet sees plan prices & imports opening balances; `accounts.owner_id` without active `gym_users` row is blocked; manager preview duplicate check runs under branch RLS; `HelpSupportModal` exposes 11-col templates to `staff`; and live deployment of `20261214*` is unverified in repo (`gymapra_live_schema.sql` = 0 bytes). |

---

## 4. Missing Live Database Evidence

Because **`v2/gymapra_live_schema.sql` is 0 bytes** and `v2/supabase_schema.sql` (`pg_dump -n public` on `2026-11-20`) is stale and schema-only (`public`):

1. **Deployment Status of Post-Nov-20 Migrations:** Unverified on live DB `isuuitopdcplbmsbboel` whether `20261101000001` (`payments_member_insert_pending`), `20261101000002` (`renewed`/`completed`), `20261101000003` (`rejected`), `20261214000001`/`000002` (Quick Migration columns & `quick_import_members_v1`), or `20261215000001` (`idempotency_key` & `quick_enroll_member_v1`) are applied, or whether `attendance_member_insert_own` reflects `20261015000001` (no branch/status check) vs `supabase_schema.sql` (restored check).
2. **`supabase_migrations.schema_migrations` History:** Exact applied migration versions and any manual Dashboard SQL drift are unknown.
3. **Storage Buckets & `storage.objects` RLS Policies:** `profiles.avatar_url`, `members.avatar_url`, `expenses.receipt_url`, and `/storage/` signed/public URL checks exist in app code, with zero Storage DDL exported in the repo.
4. **`auth.*` Schema, Triggers, JWT Hooks & GoTrue Config:** Live status of custom `auth.users` triggers, JWT Custom Claims hooks, Email Confirmation enforcement (`confirm_email`), Resend SMTP verification, allowed Redirect URLs, and session timeouts is unknown.
5. **Default Privileges & Built-in Function ACLs (`pg_default_acl`, `pg_proc.proacl`):** `pg_dump` omits ACLs when equal to PostgreSQL defaults (which grant `EXECUTE` to `PUBLIC`) and `supabase_schema.sql` only includes `postgres` defaults, omitting objects created by `supabase_admin` / Dashboard roles.
6. **`supabase_realtime` Publication Members & Event Triggers:** `supabase_schema.sql:1445` omits which tables are published to Realtime (risk of PII broadcast) and whether any `pg_event_trigger` auto-enables RLS on new tables.
7. **Missing Schema Columns Expected by App Code:** Whether `branches.phone` (written by `branches.ts:33,78`, `onboarding.ts:114`) or `gyms` `INSERT` policy exists on live DB today is unconfirmed.
8. **Live Tenant Integrity Baseline:** Count of orphaned `accounts` (no `gyms`), `accounts.owner_id` users lacking matching active `gym_users` (`role='owner'`), active gyms with 0 branches, non-owner `gym_users` with 0 `user_branch_access` rows, and existing duplicate member phones/rows.

---

## 5. Proposed Authorization Architecture & Exact Implementation Map

### 5.1 Core Security Invariants (Target SEC-01 Contract)
1. **Verified Identity:** All protected operations require `auth.uid()` (excluding recovery-only sessions at Next.js/session boundaries). Security-definer RLS helpers MUST read `(SELECT auth.uid())` directly—**zero arbitrary `p_user_id` parameters exposed to `authenticated`**.
2. **Active Gym Membership:** Both SQL helpers and `guard.ts` must verify `gym_users.status = 'active'` (account owners without a `gym_users` row must be backfilled/maintained atomically via DB triggers/RPCs; a suspended `gym_users` row blocks operational access unless owner account integrity dictates otherwise).
3. **Capability-Based Role Enforcement in UI, Actions, AND RLS:**
   - Replace `is_gym_owner` (which conflated `owner` & `partner`) and generic `has_branch_access` writes with dedicated SQL helpers: `public.current_gym_role(p_gym_id uuid)`, `public.has_gym_capability(p_gym_id uuid, p_capability text)`, and branch-strict `public.has_branch_capability(p_branch_id uuid, p_capability text)` (`SET search_path = ''`, callable safely by RLS without `PUBLIC` privilege abuse).
4. **Explicit Fail-Closed Branch Authorization:**
   - `owner` and `partner` access all active branches of their gym (and `owner` can inspect archived branches on `/branches`).
   - `manager`, `staff`, and `trainer` ONLY access active branches explicitly present in `user_branch_access`. **Zero rows in `user_branch_access` = zero branches (`[]`)** — remove `guard.ts:251-256` and all layout/page fallbacks, and ensure queries with `effectiveBranchIds.length === 0` short-circuit (`return []`) rather than dropping `.in("branch_id", ...)`!
   - Replace `guard.ts:209-237` client-side auto-branch-creation & synthetic `default-${gymId}` IDs with clean DB invariant + workspace error handling.
5. **Strict Server/DB Resource Ownership & Cross-Branch Binding:**
   - Update triggers `sync_gym_id_from_branch()` and `sync_memberships_gym_and_branch()` to **unconditionally derive/overwrite or assert** `gym_id` & `branch_id` from authoritative parent rows (`branches.gym_id`, `members.branch_id`), blocking cross-tenant mismatches.
   - Server Actions verifying `targetBranchId` MUST first verify the target record's **existing** `gym_id` and `branch_id` belong to `context.gymId` & `context.branchIds` before mutating or moving branches.
6. **Financial Immutability & Ledger Integrity:**
   - **Prohibit hard `DELETE` RLS policies** on `accounts`, `gyms`, `branches`, `members`, `memberships`, `payments`, and `expenses` for standard client roles. Use cancellation/void/archive state transitions or audited owner-only `SECURITY DEFINER` RPCs where deletion is genuinely required (e.g., unused plans with 0 contracts; today's mistaken attendance by Manager+).
   - Enforce `0 < amount <= currentDue` across `recordPaymentAction`, `submitMemberUpiPaymentAction`, `validatePaymentAmountAgainstDues`, and SQL payment triggers/RPCs (blocking `currentDue === 0`).
   - Require `payments:manage` (`manager+` / `owner+`, per owner approval) on `verifyPaymentAction` with atomic `.eq("payment_status", "pending")` CAS.
7. **Restricted Member Self-Service & Profile Privacy:**
   - `profiles`: Restrict `SELECT` to `id = (SELECT auth.uid())` OR active co-worker/owner within a shared gym via a non-recursive `SECURITY DEFINER` helper `public.can_view_profile(p_profile_id uuid)` (explicitly covering **both** `gym_users` AND `accounts.owner_id` so `payments/page.tsx:125-135` preserves owner attribution!).
   - `members`: Remove direct portal `UPDATE` on `members` (or block changes to `gym_id`, `branch_id`, `user_id`, `status`, `joining_date`, `imported_at`, `migration_row_id` via `BEFORE UPDATE` trigger + restricted RPC).
   - `payments` & `attendance` portal inserts: Route through hardened `SECURITY DEFINER` RPCs (or strict `WITH CHECK`) binding active `member.status = 'active'`, valid `membership`, `member.branch_id`, `gym_id`, and `0 < amount <= derived_due`.
8. **Subscription & Invitation Hardening:**
   - Protect `accounts.{owner_id, subscription_tier, trial_ends_at}` and `gyms.account_id` via `REVOKE UPDATE` column privileges / `BEFORE UPDATE` trigger (mutable only by `service_role` or `create_owner_account` / validated `redeem_pilot_code_v1` RPC).
   - Harden `accept_invitation`: `FOR UPDATE` row lock, `AND status = 'pending'` update guard, verify `v_inv.type`, verify identity email match (where email is present; address phone-only `@wa.invite` cleanly via OTP/phone or explicit single-use confirmation), prevent `members.user_id IS NOT NULL` overwrite, block owner downgrade & suspended staff auto-reactivation, clear/replace `user_branch_access`, validate `v_inv.branch_ids` belong to `v_inv.gym_id`, and revoke pending invitations on `toggleStaffStatusAction(..., "suspend")`.

### 5.2 Exact Implementation Map (Files & SQL Objects)

- **Database Migrations (`v2/supabase/migrations/`):**
  - Core helper/trigger migration (`has_gym_capability`, `has_branch_capability`, `can_view_profile`, `user_has_member_access`, dropping `get_member_branch_id` or locking to `has_branch_access`, removing public `p_user_id` overloads, unconditional `sync_*` triggers, `REVOKE ALL ON ALL TABLES/ROUTINES FROM anon`).
  - RLS hardening migration across all 14 tables (strict `TO authenticated`, capability-differentiated `payments`, `expenses`, `membership_plans`, `memberships`, `members`, `attendance`, `notices`, `branches`, `gym_users`, `user_branch_access`, `invitations`, `profiles`, `accounts`, `gyms`, plus `payments_member_insert_pending` alignment & missing `branches.phone` reconciliation).
  - Transactional RPCs (`create_owner_workspace_v2`, hardened `accept_invitation`, `create_member_invitation_v2`, `verify_upi_payment_v1`, `manage_membership_v1`, `redeem_pilot_code_v1`, `delete_or_void_*`).
- **TypeScript Auth & Utilities:**
  - `v2/lib/auth/roles.ts`, `v2/lib/auth/capabilities.ts`, `v2/lib/auth/guard.ts`, `v2/lib/auth/branch-context.ts`, `v2/lib/auth/migration-access.ts`, `v2/lib/auth/trial.ts`, `v2/lib/utils.ts`.
- **Server Actions & SSR Pages:**
  - `v2/lib/actions/{attendance,branches,expenses,gym,invitations,members,memberships,notices,onboarding,payments,plans}.ts`.
  - `v2/app/app/[gymId]/{layout,attendance,branches,dashboard,expenses,expenses/all,follow-ups,members,members/[memberId],memberships,notices,payments,reports,reports/financial,staff}/page.tsx`.
  - `v2/app/portal/[gymId]/{dashboard,attendance,payments,notices}/page.tsx`, `v2/app/invite/{staff,member}/[token]/client.tsx`.
  - `v2/components/layout/help-support-modal.tsx`, `v2/components/payments/payments-ledger-client.tsx`, `v2/components/members/{member-profile-overview-cards,member-profile-client}.tsx`, `v2/components/memberships/{memberships-client,manage-membership-modal}.tsx`, `v2/components/follow-ups/follow-ups-client.tsx`, `v2/components/attendance/staff-checkin-client.tsx`.

---

## 6. Dependency-Ordered Security Implementation Batches

### Batch 0 — Live DB Export, Conflict Resolution & Baseline Audit
- **Objects / Files Affected:** Read-only refresh of `v2/gymapra_live_schema.sql` (`pg_dump` including `public`, `storage` policy query, `schema_migrations`, `pg_proc` ACLs); resolution of concurrent `QM-02` `discount` / lint / Vitest issues in `tests/unit/qm02-regression.test.ts` & `lib/actions/members.ts`.
- **Migrations:** None.
- **Callers / Dependencies:** Required prerequisite before writing SQL migrations so schema drift vs deployed DB (`20261101*`, `20261214*`, `20261215*`, `branches.phone`) is eliminated.
- **Quick Migration Compatibility:** Confirms whether `20261214000001`/`000002` and `20261215000001` already exist in production.
- **Risks:** Applying migrations over unverified live policies without a fresh dump risks breaking production queries (`members`, `payments`, `onboarding`).
- **Acceptance Criteria:** Non-empty `v2/gymapra_live_schema.sql` + verification query snapshot; `npm run typecheck` & `npm run build` green.
- **Unauthorized-Access Tests:** Baseline read-only verification queries (Section 7).
- **Rollback:** N/A (read-only capture).

### Batch 1 — PostgreSQL Security Helpers, Oracle Closure, Trigger & `GRANT` Hardening
- **DB Objects Affected:** `public.get_member_branch_id`, `public.has_branch_access`, `public.is_gym_owner`, `public.is_gym_staff`, `public.is_member_owner`, new `public.has_gym_capability`, `public.has_branch_capability`, `public.can_view_profile`, `public.sync_gym_id_from_branch`, `public.sync_memberships_gym_and_branch`, table/default `GRANT`/`REVOKE`.
- **Required Migration:** `SEC-01A` SQL migration (`SET search_path = ''`, drop/replace internal `p_user_id` overloads or revoke from `PUBLIC, anon, authenticated` where only RLS policy internals need them, restrict `get_member_branch_id` to authorized gym/member callers or revoke `EXECUTE`, make `sync_*` unconditionally enforce authoritative `branches.gym_id` & `members.{gym_id, branch_id}`, `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon`, add `supabase/verify_sec_01.sql`).
- **Callers / Dependencies:** All RLS policies in `supabase_schema.sql` (`Batch 2`); existing `quick_import_members_v1` & `quick_enroll_member_v1` already use inline `SET search_path = ''` and remain independent.
- **Quick Migration Compatibility:** 100% compatible (`quick_import_members_v1` writes explicit `gym_id` + `branch_id` matching `branches.gym_id`, satisfying stricter `sync_*` triggers).
- **Risks:** Changing parameter signatures of `has_branch_access`/`is_gym_owner` while active policies still call 2-arg versions will fail migration -> wrap helper swap and policy migration together or preserve policy-compatible internal names (`CREATE OR REPLACE` removing `p_user_id` via `DROP` after policies update in `Batch 2`).
- **Acceptance Criteria:** Zero `SECURITY DEFINER` function leaks cross-tenant UUIDs or accepts arbitrary `p_user_id` from `authenticated`; zero `PUBLIC` / `anon` execute grants on internal helpers; `sync_*` overrides spoofed `gym_id`.
- **Unauthorized Tests:** Direct `rpc("get_member_branch_id", ...)` / `rpc("has_branch_access", { p_user_id: victim })` return `permission denied` (`42501`) or null/error from authenticated foreign client.
- **Rollback:** Transaction-wrapped SQL rollback restoring prior function definitions & grants.

### Batch 2 — RLS Capability Matrix, `profiles`/`members` Lockdown, `accounts` Billing Protection & FK/Delete Safeguards
- **DB Objects Affected:** Policies across all 14 tables (`accounts`, `gyms`, `branches`, `gym_users`, `user_branch_access`, `profiles`, `invitations`, `members`, `membership_plans`, `memberships`, `payments`, `expenses`, `attendance`, `notices`), `gyms` `INSERT` alignment, column privileges / `BEFORE UPDATE` triggers on `accounts` & `members`, financial FK protections.
- **Required Migration:** `SEC-01B` SQL migration:
  - `profiles`: `SELECT` uses `can_view_profile(id)` (covering `gym_users` + `accounts.owner_id`).
  - `accounts`: block client `DELETE`; protect `owner_id`, `subscription_tier`, `trial_ends_at` via `BEFORE UPDATE` trigger / `REVOKE UPDATE` (`service_role` & RPC only).
  - `gyms` & `branches`: separate `branches:manage` (`owner` only) from `partner`; reconcile `branches.phone` column; remove client `DELETE` on `gyms`/`branches`/`members`/`payments`/`memberships`/`expenses`.
  - `gym_users` & `user_branch_access`: enforce `owner` vs `partner` hierarchy (`partner` cannot edit `owner`/`partner` or self-escalate); backfill `accounts.owner_id` into active `gym_users` (`role = 'owner'`) + keep synced on workspace creation.
  - `members`: remove unrestricted self-`UPDATE` (`members_update` split into staff `members:manage` vs restricted self-update trigger/RPC blocking `status`/`branch_id`/`gym_id`/`user_id`).
  - `membership_plans`, `memberships`, `payments`, `expenses`, `notices`, `attendance`: gate `SELECT/INSERT/UPDATE/DELETE` by role capability & branch (`trainer` cannot write `members`/`memberships`/`plans`/`payments`/`expenses`/`notices` or delete `attendance`; `staff` cannot delete `payments`/`expenses`/`attendance` or approve `payments`; `member` pending UPI & check-in strictly validate branch + active plan + positive due).
- **Callers / Dependencies:** `lib/actions/*`, `app/app/[gymId]/payments/page.tsx:127` (owner profile lookup preserved via `can_view_profile`), `app/app/[gymId]/attendance/page.tsx:96`, `lib/actions/invitations.ts#createMemberInvitationAction` (requires RPC or updated `invitations` policy allowing `members:manage` for `type = 'member'`).
- **Quick Migration Compatibility:** `quick_import_members_v1` & `quick_enroll_member_v1` run `SECURITY DEFINER`, bypassing table RLS while respecting all `BEFORE UPDATE` / check constraints — zero breakage, PROVIDED preview phone duplicate queries (`members.ts:1022`) still work for `owner`/`manager` (both retain `members:view`).
- **Risks:** Tightening RLS **before** updating `completeOnboardingAction`, `createMemberInvitationAction`, `redeemPilotCodeAction`, `attendance/page.tsx:96`, or `verifyPaymentAction` will intentionally surface failures on mis-authorized client paths -> deploy in lockstep with `Batch 3`/`4`/`5` (or update app queries first before tightening RLS in production).
- **Acceptance Criteria:** Direct PostgREST/SDK calls fail (`42501` / 0 rows) for `trainer` on `payments`/`expenses`, `staff` on `payments` update/delete & `expenses`, `partner` on `branches` C/U/D & `owner` `gym_users`, `member` updating `members.status`/`branch_id`, `owner` modifying `subscription_tier`, and cross-gym `profiles` reads.
- **Unauthorized Tests:** Isolated Supabase integration suite testing every denied matrix cell directly against PostgREST using real `authenticated` JWTs for each of the 6 roles.
- **Rollback:** Keep pre-migration `CREATE POLICY` snapshot from Batch 0 for instant deterministic restore.

### Batch 3 — Transactional Onboarding, Invitation Security & Subscription/Pilot RPCs
- **Files & DB Objects Affected:**
  - SQL: `public.accept_invitation`, `public.create_owner_account`, new `public.redeem_pilot_code_v1`, `public.create_member_invitation_v1` (or scoped `invitations` RLS), `invitations` status/revocation audit.
  - TS: `lib/actions/onboarding.ts`, `lib/actions/invitations.ts`, `lib/actions/gym.ts`, `app/invite/staff/[token]/client.tsx`, `app/invite/member/[token]/client.tsx`.
- **Callers / Dependencies:** `app/onboarding/page.tsx`, `app/signup/page.tsx`, `components/staff/invite-staff-modal.tsx`, `components/settings/settings-view-client.tsx`.
- **Quick Migration Compatibility:** Ensures new owners created via `onboarding` ALWAYS receive an active `gym_users` (`role = 'owner'`) row + active Main Branch, fixing `canRunQuickMigration`'s owner detection gap cleanly!
- **Risks:** Changing `@wa.invite` phone-invite acceptance requires clear rule when an existing user opens a WhatsApp invite link (must warn & match signed-in account / verify phone or require sign-out before accepting!).
- **Acceptance Criteria:** Single atomic onboarding transaction (zero orphan `accounts` loop); `accept_invitation` enforces `FOR UPDATE`, `status = 'pending'`, email/phone match, `type` match, `user_id IS NULL` for members, owner protection, suspended-staff non-reactivation, and `branches.gym_id` check; `createStaffInvitationAction` requires >=1 active branch for non-owner/non-partner roles; `toggleStaffStatusAction` revokes pending invitations; `redeemPilotCodeAction` single-use per account via RPC.
- **Unauthorized Tests:** Concurrent invitation replay (`Promise.all`), wrong-user email claim, member claim hijack, suspended-staff invite reuse, owner downgrade invite, repeat pilot code reuse.
- **Rollback:** Revert action wrappers + restore `accept_invitation` / `create_owner_account` SQL definitions cleanly.

### Batch 4 — Fail-Closed Branch Guard (`guard.ts`), Capability Alignment & SSR Route Gating
- **Files Affected:** `lib/auth/guard.ts`, `lib/auth/capabilities.ts`, `lib/auth/migration-access.ts`, `lib/auth/branch-context.ts`, `app/app/[gymId]/layout.tsx`, `app/app/[gymId]/{attendance,branches,dashboard,expenses,expenses/all,follow-ups,members,members/[memberId],memberships,notices,payments,reports,staff}/page.tsx`.
- **Migrations:** None (application layer aligned with `Batch 1`/`2` SQL).
- **Callers / Dependencies:** Every authenticated `/app/[gymId]/*` route and server action.
- **Quick Migration Compatibility:** Removes `guard.ts:251-256` fallback globally so `guard.ts` and `migration-access.ts` share identical fail-closed semantics; ensures `members/page.tsx` passes all `quickImportBranches`'s active plans to `BulkImportModal` (fixing stale plan-blocker bug when switching branches!).
- **Risks:** Any existing production non-owner user with 0 `user_branch_access` rows will cleanly lose access (showing an "Ask owner to assign a branch" state instead of leaking all branches) — audit live DB in Batch 0 first to backfill legitimate single-branch staff if needed!
- **Acceptance Criteria:** 0 `user_branch_access` rows for non-owner/partner yields `branchIds = []` and zero unscoped fallback queries; `branches/page.tsx` & `staff/page.tsx` enforce capability guards; `attendance/page.tsx:96` scopes `profiles` to gym staff; `trainer`/`staff` never receive serialized `payments`/financial totals on `/dashboard`, `/members`, `/members/[id]`, `/memberships`, `/follow-ups`; `notices/page.tsx` hides mutations from `trainer`; `HelpSupportModal` hides Quick Migration templates from `staff`.
- **Unauthorized Tests:** Unit + Playwright/integration tests verifying SSR props & redirects when non-owner has 0 branches, when `staff`/`trainer` visit `/branches`, `/staff`, `/reports`, `/expenses`, or `/members/[id]`.
- **Rollback:** Pure TypeScript diff revertable cleanly without DB downtime.

### Batch 5 — Operational Server Actions Hardening & Portal Fixes
- **Files Affected:** `lib/actions/{attendance,branches,expenses,members,memberships,notices,payments,plans}.ts`, `lib/utils.ts` (`validatePaymentAmountAgainstDues`), `app/portal/[gymId]/{dashboard,attendance,payments}/page.tsx`, `components/portal/pay-dues-modal.tsx`, `components/payments/payments-ledger-client.tsx`, `components/memberships/manage-membership-modal.tsx`, `components/attendance/staff-checkin-client.tsx`.
- **Migrations / RPCs:** Hardened RPCs if atomic multi-table mutations are moved into DB (`verify_upi_payment_v1`, `manage_membership_v1`, `assign_membership_v1`).
- **Callers / Dependencies:** Follows Batch 1–4; reconciles `QM-02` `discount` / `assignMembershipAction` contract.
- **Quick Migration Compatibility:** Preserves `quickEnrollMemberAction` & `bulkImportMembersAction` contracts; adds matching `branch_id`/`gym_id`/dues invariants to remaining manual paths.
- **Risks:** Closing `dues === 0` payment gap may affect tests or workflows expecting advance/overpayment — confirm Owner policy first.
- **Acceptance Criteria:**
  - `verifyPaymentAction`: requires `payments:manage` + branch check + `.eq("payment_status", "pending")` CAS (UI drawer hidden from `staff`).
  - `recordPaymentAction` & `submitMemberUpiPaymentAction`: block `currentDue <= 0`, validate `member.branch_id === branchId`, `member.gym_id === gymId`, `membership.member_id === memberId`, restrict `staff` payment status creation.
  - `undoCheckInAction`: requires authorized management role (not `trainer`), `gym_id`, `targetBranchId`, `todayIST` guard.
  - `updateMemberAction`, `renewMembershipAction`, `assignMembershipAction`, `manageMembershipAction`, `updateExpenseAction`, `deleteExpenseAction`, `toggleNoticeAction`, `deleteNoticeAction`, `updatePlanAction`: verify source record's `gym_id` & `branch_id` belong to `context.gymId` & `context.branchIds`; fix `manageMembershipAction` `change_plan` gym check & freeze double-counting.
  - Portal `.single()` queries scoped explicitly to `.eq("gym_id", gymId)` / branch join, preventing multi-gym crashes.
- **Unauthorized Tests:** Action-level & DB-backed integration tests for cross-branch member/expense/notice/membership updates, foreign `planId` swap, `staff` calling `verifyPaymentAction`, `trainer` calling `undoCheckInAction`, payment on `$0` dues, and multi-gym portal `.single()`.
- **Rollback:** Standard TS + additive RPC revert.

---

## 7. Required Read-Only Database Verification Queries (Batch 0 Diagnostic Pack)

Run **read-only** via Supabase SQL Editor / `psql` against the target environment before executing any security migration:

```sql
-- 1. Deployed migration history (compare against v2/supabase/migrations/)
SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;

-- 2. All public tables: RLS enabled & force status
SELECT n.nspname, c.relname, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname;

-- 3. Active RLS policies & target roles (public vs authenticated)
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname IN ('public', 'storage') ORDER BY schemaname, tablename, policyname;

-- 4. Table-level privileges for anon / authenticated / PUBLIC
SELECT table_schema, table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('PUBLIC', 'anon', 'authenticated')
GROUP BY 1, 2, 3 ORDER BY 2, 3;

-- 5. SECURITY DEFINER functions, search_path settings, and effective ACLs
SELECT p.oid::regprocedure AS signature, p.prosecdef AS security_definer, p.proconfig AS config,
       has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' ORDER BY 1;

-- 6. Triggers, FK delete rules, Realtime publication, and Storage buckets
SELECT event_object_table, trigger_name, action_timing, event_manipulation, action_statement
FROM information_schema.triggers WHERE trigger_schema = 'public' ORDER BY 1, 2;

SELECT conrelid::regclass AS child_table, conname, confrelid::regclass AS parent_table,
       CASE confdeltype WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT' WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' WHEN 'd' THEN 'SET DEFAULT' END AS on_delete
FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace ORDER BY 1, 2;

SELECT schemaname, tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime';
SELECT id, name, public FROM storage.buckets;

-- 7. Quick Migration + QM-02 + Live Tenant Hygiene Diagnostics (counts only, zero PII)
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'branches' AND column_name IN ('phone','is_main'))
    OR (table_name = 'members' AND column_name IN ('gym_id','joining_date','imported_at','migration_row_id'))
    OR (table_name = 'memberships' AND column_name IN ('gym_id','branch_id','agreed_fee','opening_paid_amount','opening_due_amount','pending_dues'))
    OR (table_name = 'payments' AND column_name IN ('idempotency_key','status')))
ORDER BY 1, 2;

SELECT
  (SELECT count(*) FROM public.accounts a WHERE NOT EXISTS (SELECT 1 FROM public.gyms g WHERE g.account_id = a.id)) AS orphan_accounts,
  (SELECT count(*) FROM public.accounts a JOIN public.gyms g ON g.account_id = a.id
   WHERE a.owner_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.gym_users gu WHERE gu.gym_id = g.id AND gu.user_id = a.owner_id AND gu.status = 'active')) AS owners_missing_active_gym_user,
  (SELECT count(*) FROM public.gym_users gu
   WHERE gu.status = 'active' AND gu.role IN ('manager','staff','trainer')
     AND NOT EXISTS (SELECT 1 FROM public.user_branch_access uba WHERE uba.gym_user_id = gu.id)) AS active_staff_without_branches,
  (SELECT count(*) FROM public.gyms g WHERE NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.gym_id = g.id AND b.is_active = true)) AS gyms_without_active_branch;
```

---

## 8. Security Acceptance Criteria & Mandatory Database Verification Matrix

### 8.1 Acceptance Criteria (Release Gate)
1. **Fail-Closed Branch & Tenant Isolation:** Zero `guard.ts` or page-level all-branch fallbacks for `manager`, `staff`, or `trainer` with empty/archived `user_branch_access`. Unauthenticated & cross-gym access rejected at both SSR/Action and PostgreSQL RLS.
2. **UI = Action = Database Parity:** No role can execute via direct PostgREST/Supabase RPC any read, write, financial query, or delete denied by `ROLE_CAPABILITIES`.
3. **Zero Cross-Tenant / Membership Oracles:** `get_member_branch_id` and arbitrary `p_user_id` parameters removed/locked; `profiles` only readable by self or verified same-gym users (`can_view_profile` including `accounts.owner_id`).
4. **Protected Billing & Immutable Financial History:** Clients cannot alter `accounts.{owner_id, subscription_tier, trial_ends_at}` or hard-delete `accounts`, `gyms`, `branches`, `members`, `memberships`, `payments`, or `expenses`; `currentDue === 0` blocks excess payments; `verifyPaymentAction` requires `payments:manage` + branch check + CAS.
5. **Hardened Invitations:** `accept_invitation` passes concurrent `FOR UPDATE` race tests, email/identity matching, type validation, owner non-downgrade, suspended-staff non-reactivation, and branch ownership checks.
6. **Verified Database Tests:** Isolated non-production Supabase integration tests (`describe.skipIf(...)` anchored strictly against a staging/local Supabase project, never `isuuitopdcplbmsbboel`) verify **actual PostgreSQL RLS & RPC denials (`42501` / 0 rows)** using signed-in JWT clients for each role.

### 8.2 Mandatory End-to-End & Database Test Matrix

| Test Case | Principal / Attack Vector | Expected Next.js Result | Expected Direct Supabase SDK / DB Result |
|---|---|---|---|
| **T1: Unauthenticated** | No session / expired JWT calling routes, Server Actions, PostgREST, RPCs | Redirect `/login`; Actions fail auth | `401`/`42501` or `0` rows on all 14 tables & all functions (except public `verify_invitation_token` hash lookup) |
| **T2: Cross-Gym User** | Valid `owner`/`manager` JWT from Gym A reading/writing Gym B IDs, calling `get_member_branch_id`, reading `profiles` | `AuthorizationError` (`guard.ts`) | `0` rows returned from `members`/`payments`/`gyms`/`profiles`; `42501` / error on RPCs & writes |
| **T3: Manager Unassigned Branch** | Active `manager` assigned to Branch 1 querying/mutating Branch 2 via Actions or `quick_import_members_v1` / PostgREST | Branch selector shows Branch 1 only; Action throws `No access to this branch` | PostgREST returns `0` Branch 2 rows; writes/RPCs fail RLS / `42501` |
| **T4: Staff Restricted Ops** | Active `staff` calling `verifyPaymentAction`, `rejectPaymentAction`, `createPlanAction`, `createExpenseAction`, `manageMembershipAction` (cancel/other branch), visiting `/staff` or `/branches`, or direct `payments`/`expenses`/`membership_plans` SDK `UPDATE`/`DELETE` | Redirect away from `/staff`, `/branches`, `/expenses`, `/reports`; `payments:manage` denies Verify; Verify drawer hidden | PostgREST `UPDATE`/`DELETE` on `payments`, `membership_plans`, `expenses`, `members`, `memberships` rejected by RLS (`42501` / 0 rows affected) |
| **T5: Trainer Financial Attempts** | Active `trainer` calling `recordPaymentAction`, `undoCheckInAction`, viewing `/members/[id]` / `/memberships` / `/follow-ups`, visiting `/branches`/`/staff`/`/notices`, or direct SDK `SELECT`/`WRITE` on `payments`/`expenses`/`notices` | Zero financial figures/tabs rendered on UI or serialized RSC payload; Actions deny (`payments:record`, `notices:manage`, attendance undo); `/branches` & `/staff` redirected | `SELECT` on `payments` & `expenses` returns `0` rows (or column-restricted view); `INSERT/UPDATE/DELETE` on `payments`, `expenses`, `members`, `memberships`, `plans`, `notices`, `attendance` denied (`42501`) |
| **T6: Suspended User** | Staff/Manager toggled to `status='suspended'` reusing cached browser tab, server action, JWT PostgREST query, or unrevoked invite link | Middleware/guard rejects `AuthorizationError("Account is suspended")`; login blocked | `is_gym_staff`, `has_branch_access`, `has_gym_capability`, `quick_import_members_v1` return `false` / `42501`; `accept_invitation` fails (`revoked` / suspended guard) |
| **T7: Zero-Branch Non-Owner** | Active `manager`/`staff`/`trainer` with `0` rows in `user_branch_access` | `guard.ts` returns `branchIds = []`, empty data (no all-branch fallback!), clear guidance state | `has_branch_access` & `has_branch_capability` return `false`; `0` operational rows returned; all writes fail (`42501`) |
| **T8: Direct Supabase API Bypass** | Signed-in `member` or `staff` calling `supabase.from(...)` directly with browser anon key | N/A (bypasses Next.js cleanly tested here!) | `member` `UPDATE members SET status='active', branch_id=victim` **FAILS**; `member` `INSERT` pending UPI for foreign `membership_id`/already paid contract **FAILS**; `profiles` returns same-gym only |
| **T9: Invite Replay & Identity Mismatch** | (a) Concurrent `Promise.all` accept by User A & User B; (b) User B with wrong email accepting User A invite; (c) Claiming already-linked `members.user_id IS NOT NULL`; (d) Lower invite against `owner` | Second caller / mismatched email rejected cleanly | `accept_invitation` `FOR UPDATE` commits at most 1 acceptance; rejects email mismatch, non-null `members.user_id`, owner role overwrite, foreign `branch_ids` |
| **T10: Unauthorized Subscription Mutation** | `owner` or `partner` running `supabase.from("accounts").update({ subscription_tier: "enterprise", trial_ends_at: "2099-01-01" })` or replaying `redeemPilotCodeAction` twice | Pilot code second call rejected (`already redeemed`); `partner` blocked | Trigger / column privilege raises `42501` blocking client write to `subscription_tier` / `trial_ends_at` / `owner_id` |
| **T11: Unauthorized Quick Migration** | `partner`, `staff`, `trainer`, `member`, unmapped `manager`, cross-branch `manager`, or cross-gym `owner` calling `previewBulkImportMembersAction`, `bulkImportMembersAction`, or `rpc("quick_import_members_v1")` | `AuthorizationError` before DB write | `quick_import_members_v1` raises `42501`; `0` `members`/`memberships` inserted (`tests/integration/quick-migration.isolated.test.ts` extended) |
| **T12: Unauthorized Financial Deletion** | Any client calling PostgREST `.delete()` on `payments`, `memberships`, `expenses`, `members`, `branches`, `accounts`, or `staff` deleting `attendance` | No delete UI/action for payments/members/branches/accounts; `undoCheckInAction` denied for `staff`/`trainer` | PostgREST `DELETE` rejected (`0` rows / `42501` policy absent); parent cascade deletes blocked |

---

## 9. Decisions Requiring Owner Approval Before Implementation

| # | Policy Question | Options & Recommendation |
|---|---|---|
| 1 | **Manager Financial Visibility vs. Operational Scope** | Currently `capabilities.ts` denies `manager` `financial:view` (blocking `/reports` Financial tab), yet grants `payments:record`, `payments:manage`, `expenses:manage`, plus Quick Migration opening balances (`agreed_fee`, `opening_paid_amount`, `opening_due_amount`). **Recommend:** Grant `manager` branch-scoped `financial:view` **OR** restrict `manager` away from financial reports & expenses consistently across UI/Actions/RLS. |
| 2 | **Staff Operational Limits (`payments:manage`, `cancel`, `undo`, `notices`)** | **Recommend:** `staff` may **create** manual payments (`paid`/`partial` <= `currentDue`) and **assign/renew** memberships in assigned branches, while **UPI Approve/Reject (`payments:manage`)**, **Membership Cancel/Plan-change**, **Undo Check-in**, and **Gym-wide Notices** require `manager+`. |
| 3 | **Partner Authority vs. Owner** | Currently `capabilities.ts` reserves `settings:manage`, `billing:manage`, `branches:manage` for `owner`, while SQL `is_gym_owner` treats `partner === owner`. **Recommend:** Align SQL so `partner` **cannot** modify `owner` `gym_users` rows, gym settings, billing, or `branches` C/U/D (or explicitly add `branches:manage` to `partner` if intended). |
| 4 | **Quick Migration Plan Prices & Opening Balances for Managers** | Confirm whether branch-mapped `manager` should retain ability to preview plan prices and import `agreed_fee` / `opening_paid_amount` / `opening_due_amount`, or be restricted to directory-only import (`owner`-only for financial migration). |
| 5 | **Owner `gym_users` Row & Self-Suspension Invariant** | Currently `guard.ts:193-195` forces `accounts.owner_id` to `owner` ignoring `gym_users.status`, whereas `quick_import_members_v1` requires an active `gym_users` row. **Recommend:** Guarantee every `accounts.owner_id` automatically holds an active `gym_users` (`role = 'owner'`) row and cannot be suspended/removed by anyone (except sole-owner invariant). |
| 6 | **Hard Deletion vs. Archiving / Reversal** | Confirm prohibiting client `DELETE` on `accounts`, `gyms`, `branches`, `members`, `memberships`, `payments`, and `expenses` (replacing with archive/void/reversal flows and unused-plan delete only). |
| 7 | **Overpayment / Zero-Dues Payments** | Confirm blocking payments when verified `currentDue === 0` (`payments` & member UPI portal) vs designing explicit advance credit support later. |
| 8 | **Phone-Only Invite Identity (`@wa.invite`) & Member Self-Update Scope** | Decide whether phone-only staff/member invites require Supabase Phone OTP or an explicit unauthenticated-warning confirmation step when another user is signed in, and confirm whether portal members should have **zero** direct `members` update capability or profile-only (`full_name`/`phone`) update via RPC. |
| 9 | **Trial Duration (`14d` vs `60d`) & Tier Enforcement Activation** | Reconcile `master_schema.sql` `14 days` vs `lib/auth/trial.ts` `60 days` and confirm when trial expiration & `Starter`/`Pro` feature gating (`billing:manage`) will switch from advisory banner (`allowed: true`) to active enforcement. |

---

## 10. SEC-02 Approved Capability Matrix, Helper Dependency Strategy & Migration Reconciliation

### 10.1 Approved Role Capability Matrix (Implemented in `lib/auth/capabilities.ts`)

| Capability | Owner | Partner | Manager | Staff | Trainer |
|---|---|---|---|---|---|
| `settings:manage` / `billing:manage` | Yes | No | No | No | No |
| `branches:manage` | Yes | Yes | No | No | No |
| `staff:manage` / `invitations:manage` | Yes | Yes (below partner) | No | No | No |
| `plans:manage` | Yes | Yes | Yes (Assigned Br) | No | No |
| `members:manage` / `memberships:manage` | Yes | Yes | Yes (Assigned Br) | Yes (Assigned Br) | No |
| `members:view` | Yes | Yes | Yes (Assigned Br) | Yes (Assigned Br) | Yes (Assigned Br) |
| `payments:record` | Yes | Yes | Yes (Assigned Br) | Yes (Assigned Br) | No |
| `payments:manage` / `expenses:manage` | Yes | Yes | Yes (Assigned Br) | No | No |
| `financial:view` / `reports:view` | Yes | Yes | Yes (Assigned Br) | No | No |
| `attendance:record` | Yes | Yes | Yes (Assigned Br) | Yes (Assigned Br) | Yes (Assigned Br) |
| `attendance:override` | Yes | Yes | Yes (Assigned Br) | No | No |
| `notices:manage` / `notices:view` | Yes | Yes | Yes (Assigned Br) | Yes (Assigned Br) | View only |
| Quick Migration (`migration-access.ts`) | Yes | No | Yes (Assigned Br) | No | No |

### 10.2 Database Helper Dependency Matrix (`supabase/proposals/20261216000002_sec02_db_auth_helpers_strategy.sql`)

| Helper Function | Caller-Bound `auth.uid()` | Owner vs Partner Separation | Dependent RLS / RPCs | SEC-03 Migration Note |
|---|---|---|---|---|
| `is_gym_owner(p_gym_id, p_user_id)` | Yes (`p_user_id IS DISTINCT FROM auth.uid()`) | True `accounts.owner_id` only | `gyms`, `accounts`, `branches`, `gym_users` | Must deploy alongside `is_gym_owner_or_partner` so partner policies retain intended access |
| `is_gym_owner_or_partner(p_gym_id)` | Yes | Owner + active `partner` | `branches`, `staff`, `plans`, `invitations` | New helper introduced for shared owner/partner RLS |
| `is_gym_staff(p_gym_id, p_user_id)` | Yes | Owner + active `gym_users` | `gyms`, `notices`, `payments`, `expenses` | Must remain paired with capability checks in SEC-03 |
| `has_branch_access(p_branch_id, p_user_id)` | Yes + active branch check | Owner/Partner gym-wide; fail-closed `user_branch_access` | `members`, `memberships`, `payments`, `expenses`, `attendance`, `membership_plans` | Removes implicit fallback; historical reads needing archived branches must check gym/branch read policy explicitly |
| `is_member_owner(p_member_id, p_user_id)` | Yes + `status = 'active'` | N/A | Portal `members`, `memberships`, `payments`, `attendance` | Protects against inactive/unlinked user probing |
| `get_member_branch_id(p_member_id)` | Internal use only | N/A | `memberships`, `payments`, `attendance` policies | `REVOKE EXECUTE FROM PUBLIC, anon, authenticated` in SEC-03 |
| `has_follow_up_role(p_gym_id, p_branch_id)` | Yes + active branch check | Excludes `trainer` | `follow_up_states`, `follow_up_activities`, `follow_up_scripts`, `record_follow_up_activity_v1` | Preserves `20261215000007` fail-closed contract |

### 10.3 Migration Reconciliation Status
- **Verified Live by Owner:** 17 `public` tables, 0 `TRUNCATE` privileges for `anon`/`authenticated`, 12 duplicate indexes removed (12 valid retained), `follow_up_states` branch-transfer trigger execute revoked, and `expenses.idempotency_key` + unique index present live.
- **Local Repository State:** Executable `supabase/migrations/` holds 17 files (`20260912000001` through `20261215000007`) untouched; unapproved/candidate SQL stays isolated under `supabase/proposals/` (`000008` expense void/idempotency, `000009` offers, `000010` branding/notices RLS, `000011` index verification, `000012` reporting RPC, `20261216000001` SEC-02 `quick_manual_checkin_v1`, `20261216000002` SEC-03 DB helper strategy).

