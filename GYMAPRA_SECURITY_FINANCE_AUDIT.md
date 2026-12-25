# GymApra V2 — Pass 1: Security & Financial Integrity Audit

**Target Branch:** `ui/prelaunch-refinement` (HEAD `06fdd44`, working directory `v2/`)  
**Audit Scope:** Read-only deep audit of security boundaries, multi-tenant/branch isolation, membership contracts, and financial integrity.  
**Operational Rule Applied:** Read-only code, SQL schema/migration, and test baseline inspection only. No source files, migrations, or Supabase records were modified, and no tests were executed against production Supabase.

---

## 1. Executive Summary & Readiness Verdict

GymApra V2's UI sprint is visually complete, TypeScript compilation passes (`0` errors), and 355 of 358 existing unit tests pass, **but the backend data layer and server actions currently contain critical security, financial-integrity, and schema-drift defects (`P0`) that make real-money customer onboarding and multi-tenant production use unsafe.**

### Top Critical Blockers (`P0`)

1. **Multi-Tenant & Cross-Branch Data Exposure in RLS & App Queries (`SEC-01`, `SEC-02`, `DB-01`):**
   - `profiles` RLS (`profiles_select_authenticated` / `profiles_select` in `20261015000001_phase2_rls_hardening.sql:156-157` and `supabase_schema.sql:1406`) allows **any authenticated user to `SELECT` every user's `profiles` row globally** (`full_name`, `phone`, `avatar_url`). `app/app/[gymId]/attendance/page.tsx:86-89` explicitly fetches `supabase.from("profiles").select("id, full_name")` with zero gym scope.
   - `payments_staff_all` RLS (`20261015000001_phase2_rls_hardening.sql:210-214`, `master_schema.sql:712`) grants **all staff roles (including `trainer` and `staff`) `FOR ALL` (`SELECT/INSERT/UPDATE/DELETE`) on `payments`** directly via the Supabase SDK.
   - `lib/auth/guard.ts:251-256` fails **open** to all active gym branches whenever a staff member has `0` `user_branch_access` rows or when all assigned branches are archived.
   - `members_own_update` RLS (`master_schema.sql:675`) has no column restriction, letting an authenticated portal member `UPDATE` their own `members.branch_id` or `members.status` via direct SDK calls.
   - `submitMemberUpiPaymentAction` (`lib/actions/payments.ts:197-257`) + `payments_member_insert_pending` RLS (`20261101000001_portal_features.sql:9-20`) do not verify that `gymId`/`branchId` matches the member's own branch/gym, and member invitation acceptance (`app/invite/*`, `supabase_schema.sql:48-117`) accepts whichever session is signed in without checking email match or `user_id IS NULL`.

2. **Broken Payment Cap, Missing `pending_dues` Column, and Zero DB Idempotency (`FIN-01`, `FIN-02`, `DB-02`):**
   - `recordPaymentAction` (`lib/actions/payments.ts:61-93`) queries `memberships.pending_dues` and **silently ignores query errors**. Neither `supabase_schema.sql`, `master_schema.sql`, nor any migration defines `memberships.pending_dues`. Consequently, `targetMembership` evaluates to `null`, bypassing `validatePaymentAmountAgainstDues()` completely and allowing arbitrary overpayments on fully paid or partially paid memberships.
   - Even if `pending_dues` existed, `lib/utils.ts:105-120` only checks `if (dues > 0 && paymentAmount > dues)` — so **`dues === 0` returns `{ isValid: true }`**, permitting extra payments on already paid contracts.
   - `recordPaymentAction` (`lib/actions/payments.ts:118-133`) strips `idempotency_key` before `.insert(...)` (`// 4. Atomic insert without non-existent schema columns`) and falls back to a racy 10-second `SELECT`, while `verifyPaymentAction` (`lib/actions/payments.ts:316-349`) updates `payment_status` without `.eq("payment_status", "pending")` (allowing double approval under concurrency) and checks `"payments:record"` instead of `"payments:manage"`.

3. **Unpersisted Discounts, Retroactive Plan Price Drift & Non-Atomic Contracts (`FIN-03`, `FIN-04`, `CONT-01`):**
   - There is no persisted `agreed_fee`, `discount_amount`, or `net_payable` column on `memberships`. Discounts are written only into free-text `notes` (`quickEnrollMemberAction`, `assignMembershipAction`, `renewMembershipAction`), while Dashboard, Members, Member Profile, and Follow-ups compute dues dynamically from **live `membership_plans.price - SUM(paid/partial payments)`**. Any discount appears as unpaid dues, and editing a plan's price retroactively changes historical members' "agreed fee" and outstanding dues across active views.
   - Enrollment (`quickEnrollMemberAction`), assignment (`assignMembershipAction`), and renewal (`renewMembershipAction`) run sequential multi-table writes with **no PostgreSQL transaction** and **swallow membership/payment insert errors** while still returning `{ success: true }`.
   - `ManageMembershipModal` (`components/memberships/manage-membership-modal.tsx:124-147`) + `manageMembershipAction` (`lib/actions/memberships.ts:424-431`) **double-adds `freezeDays`** (`+14/+30/+60` instead of `+7/+15/+30`) and can reactivate `cancelled`/`renewed`/`completed` memberships.

4. **Schema vs Code Drift Across `migrations/`, `master_schema.sql`, and `supabase_schema.sql` (`DB-02`, `DB-03`):**
   - `branches.phone` is written by `lib/actions/branches.ts:33,78` and `lib/actions/onboarding.ts:109-119`, yet does not exist in `supabase_schema.sql:448-458`.
   - `idempotency_key` exists in `master_schema.sql:172,252` & `20260912000001_add_payments_idempotency.sql:307-311` but is absent from `supabase_schema.sql:621-639` and stripped by `payments.ts`.

### Pilot Readiness Verdict

| Scenario | Verdict | Rationale & Conditions |
| :--- | :--- | :--- |
| **1. Gym Demonstration (Controlled / Fictional Data)** | **CONDITIONALLY SAFE** | Acceptable only in a single-owner isolated demo environment using synthetic data. Do **not** test freeze presets without noting double-addition (`CONT-01`), do not claim discounts reduce computed dues (`FIN-03`), and do not treat `tests/unit/payment-idempotency.test.ts` as live DB verification. |
| **2. Controlled First-Customer Onboarding & Migration** | **NOT SAFE (BLOCKED)** | Blocked by `P0` financial & tenant issues: discounts show as fake pending dues (`FIN-03`), historical plan edits alter historical balances (`FIN-04`), payments are uncapped (`FIN-01`), `idempotency_key` is dropped (`FIN-02`), and `branches.phone` / `pending_dues` schema drift causes silent/runtime failures (`DB-02`, `DB-03`). Must resolve Batch A & Batch B before onboarding a live Pune gym. |
| **3. Normal Multi-Tenant Production Operations** | **NOT SAFE (BLOCKED)** | Blocked by `P0` RLS and authorization leaks: global `profiles` read (`SEC-01`), `trainer`/`staff` direct `payments` SDK write/delete via `payments_staff_all` (`SEC-02`), fail-open empty `user_branch_access` (`SEC-03`), invitation email/overwrite flaws (`SEC-06`), missing page/action capability guards (`SEC-04`, `SEC-05`), and non-transactional payment/membership mutations (`CONT-02`). |

---

## 2. Security Boundaries & Findings

### 2.1 Auth, Middleware, Guard, and Capabilities Architecture

- **Proxy & Session Verification:** `v2/proxy.ts:1-12` delegates to `updateSession()` in `v2/lib/supabase/middleware.ts:1-155`. It uses `supabase.auth.getClaims()` and injects `x-verified-user` into request headers for `getCachedUser()` (`lib/supabase/server.ts`) and `resolvePostLoginRedirect()` (`lib/auth/redirect.ts`).
- **Central Auth Guard (`lib/auth/guard.ts`):** `getAuthorizedActionContext` / `getCachedGymAuthContext` resolves `accounts.owner_id` (assigning role `"owner"` with all gym branches) or `gym_users` (`status = 'active'`).
- **Role Capability Matrix (`lib/auth/capabilities.ts`, `lib/auth/roles.ts`):**
  - `owner`: full access.
  - `manager`: operational & financial (`payments:record`, `payments:manage`, `financial:view`, `reports:view`, `members:manage`, `plans:manage`, `branches:manage`, `expenses:manage`, `invitations:manage`, etc.; lacks gym deletion/transfer).
  - `staff` (front-desk): operational + `payments:record`, **NO** `payments:manage`, **NO** `financial:view`, **NO** `reports:view`, **NO** `staff:manage`, **NO** `plans:manage`.
  - `trainer`: `members:view`, `attendance:record`, `dashboard:view` only (**NO** `members:manage`, **NO** `payments:record`, **NO** `financial:view`).

### 2.2 Detailed Security Findings

#### `SEC-01` (`P0`) — Global Cross-Tenant `profiles` Read Policy & Full-Table Fetch
- **Evidence:** *Verified through source and schema inspection.*
- **Locations:**
  - `v2/supabase/migrations/20261015000001_phase2_rls_hardening.sql:156-157` (`profiles_select_authenticated`)
  - `v2/supabase_schema.sql:1406` (`profiles_select` using `true`)
  - `v2/app/app/[gymId]/attendance/page.tsx:86-89` (`supabase.from("profiles").select("id, full_name")`)
- **Failure Scenario:** Any logged-in user (Gym A owner, Gym A trainer, or a portal member) can query `public.profiles` directly via the Supabase JS client and dump every gym owner's, staff member's, and portal user's `full_name`, `phone`, and `avatar_url` across the entire SaaS platform. On the Attendance server component, every staff user loads all `profiles` rows platform-wide.

#### `SEC-02` (`P0`) — `payments_staff_all` RLS Permits Direct `payments` Manipulation by `trainer` & `staff`
- **Evidence:** *Verified through source and schema inspection.*
- **Locations:**
  - `v2/supabase/migrations/20261015000001_phase2_rls_hardening.sql:210-214`
  - `v2/supabase/master_schema.sql:712`
- **Root Cause:** Policy uses `FOR ALL USING (public.has_branch_access(branch_id))`. Because `has_branch_access` only verifies active `gym_users` branch association (ignoring role capabilities), `trainer` (who lacks `payments:record`, `financial:view`, and `payments:manage`) and `staff` (who lacks `payments:manage` and `financial:view`) can `SELECT`, `INSERT`, `UPDATE`, or `DELETE` `payments` rows directly using the browser Supabase anon key + JWT, bypassing server actions completely.

#### `SEC-03` (`P0`) — `guard.ts` Fails Open When `user_branch_access` Is Empty
- **Evidence:** *Verified through source inspection.*
- **Location:** `v2/lib/auth/guard.ts:251-256`
- **Root Cause:** If a non-owner `gym_users` row has zero `user_branch_access` records (e.g., partial setup, failed grant, or all assigned branches archived), `guard.ts` falls back to granting access to **all active branches in the gym** instead of failing closed (`branchIds = []`).

#### `SEC-04` (`P0`) — Trainer & Unauthorized Roles Receive Financial Data via Server Components & Unscoped Queries
- **Evidence:** *Verified through source inspection.*
- **Locations:**
  - `v2/app/app/[gymId]/memberships/page.tsx:29,59-89`: Requires only `members:view` (allowing `trainer`), yet queries `payments` unconditionally without checking `financial:view` or `payments:record`. Also `membersQuery` and `membershipsQuery` have no `.eq("gym_id", gymId)` filter if `effectiveBranchIds.length === 0`.
  - `v2/app/app/[gymId]/follow-ups/page.tsx:49,80-100`: Requires only `members:view` (allowing `trainer`), yet queries `payments` and `memberships` (no `gym_id` filter on `membershipsQuery`) and serializes `totalPaid`, `planPrice`, and `dueAmount` into `FollowUpsClient`.
  - `v2/app/app/[gymId]/members/[memberId]/page.tsx:15-48,202-205`: Requires only `members:view` (allowing `trainer`), omits `gym_id` filter on `memberRes` and `plansRes`, queries `payments` unconditionally, and serializes full `payments`, `totalPaid`, and `outstandingDues` to `MemberProfileClient`.
  - `v2/app/app/[gymId]/members/page.tsx:52-55`: Queries `payments` unconditionally even when `canViewFinancials` is `false` (only hiding `outstandingDues` at serialization on line 181).
  - `v2/app/app/[gymId]/dashboard/page.tsx:66` & `members/page.tsx:131-133`: Treats `payments:record` (held by front-desk `staff`) as sufficient for `showFinancials` / `canViewFinancials`, exposing gym-wide monthly revenue KPIs and charts despite `staff` lacking `"financial:view"` in `capabilities.ts`.
  - `v2/app/app/[gymId]/attendance/page.tsx:80-89`: Queries `memberships` and `profiles` with zero `gym_id` or `branch_id` filter.
  - `v2/app/app/[gymId]/staff/page.tsx:12` & `v2/app/app/[gymId]/branches/page.tsx:17`: Missing page-level capability checks (`staff:view`/`staff:manage`, `branches:view`/`branches:manage`).

#### `SEC-05` (`P0`) — Missing Branch/Capability Checks in Critical Server Actions
- **Evidence:** *Verified through source inspection.*
- **Locations:**
  - `v2/lib/actions/payments.ts:290,316-349` (`verifyPaymentAction` / `rejectPaymentAction`): Checks capability `"payments:record"` instead of `"payments:manage"` (allowing front-desk `staff` to approve/reject their own or others' UPI claims), and passes no `targetBranchId` to `getAuthorizedActionContext`.
  - `v2/lib/actions/payments.ts:197-257` (`submitMemberUpiPaymentAction`) + `20261101000001_portal_features.sql:9-20` (`payments_member_insert_pending`): Accepts `gymId`, `branchId`, and `membershipId` without verifying that the member belongs to `branchId`/`gymId` or that `membershipId` belongs to `memberId`.
  - `v2/lib/actions/attendance.ts:155-195` (`undoCheckInAction`): Gates on `"attendance:record"` instead of a management/undo capability (so `staff` and `trainer` can delete attendance records), deletes `.eq("id", attendanceId)` without `.eq("gym_id", ...)` or `targetBranchId` check, and lacks a server-side `check_in_date === todayIST` guard.
  - `v2/lib/actions/members.ts:20,96-148` (`quickEnrollMemberAction`), `lib/actions/memberships.ts:75-151` (`assignMembershipAction`), `lib/actions/members.ts:320-436` (`renewMembershipAction`): Accept `planId` without checking that the plan belongs to the target `gymId`/`branchId` and `is_active = true`.

#### `SEC-06` (`P0`) — Invitation Acceptance & RLS Privilege Risks
- **Evidence:** *Verified through source and schema inspection.*
- **Locations:**
  - `v2/app/invite/staff/[token]/client.tsx:40-85`, `v2/app/invite/member/[token]/client.tsx:38-85`, `v2/supabase_schema.sql:48-117`: Invitation acceptance binds the **currently logged-in session user** without verifying that the session email matches the invited email (`invitations.email`). Additionally, member invitation acceptance updates `members.user_id` without ensuring `user_id IS NULL` (risking account takeover / overwrite if a valid or leaked token is redeemed).
  - `v2/supabase/master_schema.sql:679`: `invitations_staff_all` uses `is_gym_staff(gym_id)` instead of restricting to `owner`/`manager` or `invitations:manage`, allowing any gym staff/trainer direct SDK access to invitation rows (and potentially `token_hash` / `email` / `phone`).

#### `SEC-07` (`P1`) — Portal Member Row Over-Permissive Update & Multi-Gym `.single()` Crash
- **Evidence:** *Verified through source and schema inspection.*
- **Locations:**
  - `v2/supabase/master_schema.sql:675`: `members_own_update` (`USING (user_id = auth.uid())`) has no column-level trigger/policy restriction, allowing a member to `UPDATE` `branch_id`, `status`, or `gym_id` directly via Supabase SDK.
  - `v2/supabase/migrations/20261015000001_phase2_rls_hardening.sql:235-239`: `attendance_member_insert_own` drops the `m.branch_id = attendance.branch_id AND m.status = 'active'` check present in `master_schema.sql`.
  - `v2/app/portal/[gymId]/dashboard/page.tsx:28-32`, `attendance/page.tsx:15-19`, `payments/page.tsx:32-38`: Query `.from("members")...eq("user_id", user?.id).single()` without filtering by `gym_id = gymId`, causing a runtime failure (`PGRST116` multiple rows) if one user holds member profiles in two gyms.

### 2.3 Trace of the 7 Mandatory Security Scenarios

| # | Scenario | Result | Trace & Root Cause |
| :--- | :--- | :--- | :--- |
| **S1** | **Owner of Gym A reads Gym B records** | **FAILS on `profiles` / Partially Blocked elsewhere** | On server actions/pages protected by `getAuthorizedActionContext({ gymId })`, Gym A's owner fails gym ownership/staff lookup for Gym B (`guard.ts`). However, via direct Supabase SDK or `attendance/page.tsx:86-89`, **`profiles_select_authenticated` (`20261015000001:156-157`) exposes all Gym B owner, staff, and member profiles (`full_name`, `phone`, `avatar_url`)** to Gym A's owner. |
| **S2** | **Staff from Branch 1 modifies restricted Branch 2 members** | **PARTIALLY PROTECTED (Fails Open on 0-row edge case)** | In `members.ts` / `memberships.ts` / `payments.ts`, `targetBranchId` is validated against `authContext.branchIds`. RLS `has_branch_access(branch_id)` restricts by `user_branch_access`. **Exception (`SEC-03`):** If staff has `0` `user_branch_access` rows in app code (`guard.ts:251-256`), `guard.ts` fails **open** to all active gym branches. Also `attendance.ts:155-195` (`undoCheckInAction`) omits `targetBranchId` and `gym_id` checks at the action layer (relying solely on RLS). |
| **S3** | **Trainer directly invokes payment-recording action / SDK** | **ACTION BLOCKED; DIRECT SDK WRITE EXPOSED (`P0`)** | Calling `recordPaymentAction` checks capability `"payments:record"` (`payments.ts`), which throws for `trainer`. **However:** (1) `payments_staff_all` RLS (`20261015000001:210-214`, `master_schema.sql:712`) allows `trainer` to directly `SELECT/INSERT/UPDATE/DELETE` `payments` via Supabase SDK (`SEC-02`); (2) `memberships/page.tsx`, `follow-ups/page.tsx`, `members/[memberId]/page.tsx`, `members/page.tsx` query `payments` during SSR for `trainer` (`SEC-04`). |
| **S4** | **Staff attempts to promote their own role** | **ACTION BLOCKED; `profiles` SAFE; CHECK `gym_users` RLS** | `invitations.ts` / staff actions require `"staff:manage"` (`owner`/`manager` only). Direct SDK escalation on `gym_users` requires checking live `gym_users` RLS policies (repository `master_schema.sql` restricts `gym_users` management to `is_gym_owner_or_manager` / owners, pending live DB verification). However, `invitations_staff_all` (`master_schema.sql:679`) grants all staff `ALL` on `invitations` in repo `master_schema.sql`. |
| **S5** | **Deactivated staff continues accessing records** | **BLOCKED ONCE JWT/CACHE CHECKS DB (`status = 'active'`)** | `guard.ts` filters `gym_users` by `.eq("status", "active")`, and `has_branch_access` / `is_gym_staff` SQL helpers filter `status = 'active'` (pending verification of deployed DB functions). Note: `middleware.ts` only checks JWT presence/claims, so page entry relies on `guard.ts` and RLS per request. |
| **S6** | **User tampers with `gymId`, `branchId`, `memberId`, `planId`, `membershipId` in actions** | **MULTIPLE BYPASSES (`P0`)** | 1) `quickEnrollMemberAction`, `assignMembershipAction`, `renewMembershipAction` accept a `planId` from **another gym or branch** without validating `plan.branch_id`/`gym_id` (`SEC-05`). 2) `submitMemberUpiPaymentAction` accepts `gymId`/`branchId`/`membershipId` without cross-checking member ownership (`SEC-05`). 3) `undoCheckInAction` deletes by `attendanceId` without checking `gym_id` or `targetBranchId` in the action (`SEC-05`). 4) `recordPaymentAction` never rejects mismatched `memberId`/`membershipId` if `pending_dues` select fails (`FIN-01`). |
| **S7** | **Member portal user reads/mutates unauthorized gym/member/payment records** | **EXPOSED (`P0`)** | 1) `profiles_select_authenticated` exposes all platform `profiles` (`SEC-01`). 2) `members_own_update` (`master_schema.sql:675`) has no column whitelist, allowing self-modification of `members.branch_id` or `status` (`SEC-07`). 3) `submitMemberUpiPaymentAction` + `payments_member_insert_pending` fail to bind `branch_id`/`gym_id`/`membership_id` to the member's own branch/contract (`SEC-05`). 4) Multi-gym members crash portal pages via `.single()` without `gym_id` (`SEC-07`). |

---

## 3. Financial Integrity Findings & Authoritative Source Audit

### 3.1 Authoritative Source of Financial Fields

| Financial Concept | Intended Source of Truth | Actual Current Source in Codebase | Status / Defect |
| :--- | :--- | :--- | :--- |
| **Membership Agreed Fee** | Immutable snapshot column on `memberships` (e.g., `agreed_fee`) | **Does not exist.** Live `membership_plans.price` joined at read time | **Broken (`FIN-04`):** Updating plan price retroactively changes every active/past member's fee and dues. |
| **Discount** | Validated numeric column on `memberships` (e.g., `discount_amount`) | **Does not exist.** Concatenated into `memberships.notes` text (`"Offer/Discount: ₹..."`) | **Broken (`FIN-03`):** Completely ignored by all server & UI dues calculators; discounted amounts show as unpaid balance. |
| **Amount Paid** | `SUM(payments.amount)` per `membership_id` where `payment_status IN ('paid', 'partial')` | Computed in-memory on pages (`members`, `members/[memberId]`, `follow-ups`, `dashboard`, `memberships`); missing in `recordPaymentAction` | **Conflicting:** Unlinked payments (`membership_id IS NULL`) never reduce membership dues; `'refunded'` / adjustments have no signed ledger offset. |
| **Outstanding Balance** | `MAX(0, net_agreed_fee - confirmed_paid)` persisted or computed atomically in DB | `recordPaymentAction` tries to read non-existent `memberships.pending_dues`; pages compute `plan.price - paid` inconsistently across active vs expired sets | **Broken / Conflicting (`FIN-01`, `FIN-05`):** Validation disabled in DB/action; Dashboard/Members/Profile check `status = 'active'` only, while Follow-ups checks `active + expired` (1 per member). |
| **Payment Status** | `paid`, `partial`, `pending`, `failed`, `refunded` | `recordPaymentAction` defaults `paymentStatus` to `"paid"` (`RecordPaymentModal` hardcodes `paymentStatus: "paid"` at `record-payment-modal.tsx:208`) regardless of balance; `quickEnrollMemberAction` sets `"paid"` / `"partial"` / `"pending"` | **Inconsistent:** A partial payment via `RecordPaymentModal` is recorded with `payment_status = 'paid'`. |
| **Membership Validity** | `memberships.start_date`, `memberships.end_date`, `memberships.status` | `memberships` table + client `new Date()` / `getTodayIST()` comparisons | **Conflicting (`CONT-01`, `CONT-03`):** `members/page.tsx:135` uses server local timezone (`new Date()`) instead of IST; freeze preset double-adds `freezeDays`. |
| **Collected Revenue** | Verified `payments` (`paid`, `partial`) within `payment_date` range (excluding migrated historical entries if flagged) | `SUM(amount)` for `payment_status IN ('paid', 'partial')` by `payment_date` (`dashboard/page.tsx:311-317`, `reports/page.tsx`) | **Partially Enforced (`FIN-06`):** No `is_historical` / `source` flag exists; backdated/migrated payments inflate current-period KPIs if entered for today or current month. |

### 3.2 Detailed Financial Findings

- **`FIN-01` (`P0`) — Broken `pending_dues` Validation & `dues === 0` Bypass:**
  - `lib/actions/payments.ts:61-93` selects `pending_dues` from `memberships`, a column absent from `supabase_schema.sql`, `master_schema.sql`, and all migrations. Errors are discarded, leaving `targetMembership` null and skipping `validatePaymentAmountAgainstDues()`.
  - `lib/utils.ts:105-120` checks `if (dues > 0 && paymentAmount > dues)`. When `dues === 0` (fully paid), the guard returns `{ isValid: true }` — explicitly allowing duplicate/excess payments.
  - `lib/actions/payments.ts:141-152` only attempts to decrement `pending_dues` when `validated.paymentStatus === "paid"` (skipping `"partial"`) and ignores update failures.
- **`FIN-02` (`P0`) — Payment Idempotency Bypassed & Concurrent Approval Race:**
  - `lib/actions/payments.ts:29,95-133`: Parses `idempotencyKey` from Zod input, checks for duplicates via a non-atomic 10-second `SELECT` window (raceable under concurrent requests), and intentionally **omits `idempotency_key` from the `.insert()` payload** (`// 4. Atomic insert without non-existent schema columns`), while `RecordPaymentModal` (`components/payments/record-payment-modal.tsx:200-209`) never even sends an `idempotencyKey`.
  - Note: `tests/unit/payment-idempotency.test.ts` tests an in-memory mock `Map` helper rather than `recordPaymentAction`.
  - `lib/actions/payments.ts:316-349` (`verifyPaymentAction`): Updates `payment_status = 'paid'` without `.eq("payment_status", "pending")`. Two simultaneous approval clicks both see `"pending"` and execute dues adjustment twice.
- **`FIN-03` (`P0`) — Discounts Are Never Stored Structurally or Validated:**
  - `quickEnrollMemberAction` (`lib/actions/members.ts:20,96-148`), `assignMembershipAction` (`lib/actions/memberships.ts:75-151`), and `renewMembershipAction` (`lib/actions/members.ts:320-436`) lack `discount <= planPrice` and `amountPaid <= netPayable` enforcement, store discounts solely inside `notes` text, and do not subtract discounts when calculating outstanding dues anywhere in the app.
- **`FIN-04` (`P0`) — Changing Plan Price Retroactively Alters Existing Member Balances:**
  - Because `memberships` has no `agreed_fee` / `plan_price_snapshot` column, editing a plan in `updatePlanAction` changes `membership_plans.price` for all existing active and historical memberships (`dashboard/page.tsx:351`, `members/page.tsx:163`, `members/[memberId]/page.tsx:85,143`, `follow-ups/page.tsx:182`).
- **`FIN-05` (`P1`) — Fragmented & Conflicting Outstanding Dues Definitions Across Pages:**
  - **Dashboard (`dashboard/page.tsx:160,351-355`):** Sums dues only over `status = 'active'` contracts; skips expired contracts with unpaid balances.
  - **Members (`members/page.tsx:50,163-165`):** Sums dues only over `status = 'active'` contracts; uses `new Date()` (non-IST) for expiry math (`line 135`).
  - **Member Profile (`members/[memberId]/page.tsx:138-144`):** Shows dues for `activeMembership` only; expired unpaid memberships show `₹0` outstanding dues.
  - **Follow-ups (`follow-ups/page.tsx:85,180-189`):** Inspects `active` + `expired` (choosing 1 contract per member); includes expired unpaid balances that Dashboard hides.
- **`FIN-06` (`P1`) — Historical Migrated Payments & Refund Integrity Gaps:**
  - No column distinguishes historical migrated payments from live collections, and `payments.ts` uses `RecordPaymentModal` with `paymentStatus: "paid"` hardcoded even on partial collections (`record-payment-modal.tsx:208`).
  - Manual payment logging ("Paid via UPI / Cash") creates no ledger distinction between unverified manual staff entry and portal UPI self-claims approved by staff.

### 3.3 Trace of the 10 Mandatory Financial Scenarios

| # | Scenario | Actual System Behavior | Root Cause & Reference |
| :--- | :--- | :--- | :--- |
| **F1** | **Fee ₹1,500, paid ₹1,000, attempt ₹800 payment** | **SUCCEEDS (Overpayment of ₹300 allowed)** | `recordPaymentAction` queries non-existent `pending_dues` (`payments.ts:61-93`), ignores error, skips `validatePaymentAmountAgainstDues`; `RecordPaymentModal` (`record-payment-modal.tsx:186`) only checks `amount > 0`. DB has no cap trigger. |
| **F2** | **Fully paid membership receives another payment** | **SUCCEEDS (Duplicate collection allowed)** | Even if `pending_dues` existed as `0`, `lib/utils.ts:105-120` only rejects when `dues > 0 && paymentAmount > dues`, returning `{ isValid: true }` when `dues === 0`. |
| **F3** | **Two simultaneous ₹500 payments vs ₹500 balance** | **BOTH SUCCEED (Double charge / ₹1,000 collected)** | No PostgreSQL row lock (`SELECT ... FOR UPDATE`), no atomic payment RPC, no balance trigger, and `idempotency_key` is omitted on insert (`payments.ts:118-133`). |
| **F4** | **Repeated payment submission after network timeout** | **CREATES DUPLICATE RECORD (outside 10s or on retry race)** | `RecordPaymentModal` sends no `idempotencyKey` (`record-payment-modal.tsx:200-209`), and `payments.ts:118-133` does not persist `idempotency_key` (and `supabase_schema.sql:621-639` lacks the column). |
| **F5** | **₹1,500 membership, ₹500 discount, ₹1,000 payment** | **CORRUPTED BALANCE (Shows ₹500 pending dues)** | Discount is appended to `memberships.notes` only; Dashboard, Members, Profile, and Follow-ups compute `1500 - 1000 = ₹500` unpaid balance (`FIN-03`). |
| **F6** | **Plan price edited ₹1,500 → ₹2,000 after purchase** | **RETROACTIVELY INFLATES EXISTING DUES BY ₹500** | `memberships` joins live `membership_plans.price` (`FIN-04`). Paid-in-full members suddenly appear in Pending Dues & Follow-ups owing ₹500. |
| **F7** | **Renewing a membership with an unpaid previous balance** | **UNPAID OLD BALANCE DISAPPEARS FROM ACTIVE DUES** | Previous contract status becomes `renewed`/`expired` (`members.ts:320-436`). Dashboard (`status = 'active'`), Members (`status = 'active'`), and Profile (`activeMembership`) stop counting the old unpaid balance (`FIN-05`), and Follow-ups picks only the new active contract (`follow-ups/page.tsx:174-180`). |
| **F8** | **Membership assignment succeeds, payment insert fails** | **ORPHANED UNPAID MEMBERSHIP; SILENT SUCCESS** | `assignMembershipAction` (`memberships.ts:75-151`), `quickEnrollMemberAction` (`members.ts:96-148`), and `renewMembershipAction` (`members.ts:320-436`) run separate Supabase REST calls with no DB transaction and swallow payment/membership errors. |
| **F9** | **Receipt generation for unauthorized/incorrect payment** | **UNRESTRICTED BY `payments:manage`; DATA LEAK RISK** | `payments_staff_all` RLS (`20261015000001:210-214`) exposes all branch payments to `trainer`; `verifyPaymentAction` (`payments.ts:290`) only requires `payments:record`; receipt amounts reflect raw unvalidated `payments.amount` rows. |
| **F10** | **Historical imported payments appear as current revenue** | **SUPPORTED LEGACY GAP (Inflates current revenue if today-dated)** | Currently bulk CSV import creates basic member records only; however, no `source` or `is_historical` flag exists on `payments`, so any migrated historical payments imported later without special handling will count in `SUM(amount)` if `payment_date` falls in the current month (`FIN-06`). |

---

## 4. Membership Contract & Lifecycle Findings

- **`CONT-01` (`P0`) — Freeze Days Double-Added & Invalid Lifecycle Transitions (`manageMembershipAction`):**
  - **Locations:** `v2/components/memberships/manage-membership-modal.tsx:124-147` and `v2/lib/actions/memberships.ts:424-431`.
  - **Root Cause:** On the client (`manage-membership-modal.tsx:124-129`), selecting `7 / 15 / 30` freeze days adds `days` to `membership.endDate` to populate `customEndDate`, **and** passes `freezeDays` to `manageMembershipAction`. The server action then adds `freezeDays` *again* to `endDate`, resulting in `+14 / +30 / +60` days added. Furthermore, `manageMembershipAction` does not restrict which prior `status` values can transition back to `"active"`, allowing `cancelled`, `renewed`, or `completed` contracts to be reactivated without overlap checks.
- **`CONT-02` (`P0`) — Non-Atomic Multi-Step Enrollment / Assignment / Renewal:**
  - `quickEnrollMemberAction` (`lib/actions/members.ts:20,96-148`), `assignMembershipAction` (`lib/actions/memberships.ts:75-151`), and `renewMembershipAction` (`lib/actions/members.ts:320-436`) perform sequential member insert -> membership update/insert -> payment insert over HTTP without an atomic PostgreSQL RPC. Partial failures produce orphaned records and false `{ success: true }` UI responses.
- **`CONT-03` (`P1`) — Trial Classification & Expiry Date Drift:**
  - `members/page.tsx:135,149-151` determines trial status dynamically by `durationDays <= 14 || planName.toLowerCase().includes("trial")` and compares dates against `new Date()` (host timezone) rather than IST (`getTodayIST()`), whereas `follow-ups/page.tsx:183` checks `planName.toLowerCase().includes("trial")` only, and `dashboard/page.tsx` does not treat Trial as an overview segment.
- **`CONT-04` (`P1`) — Unchecked `planId` Tenant/Branch Binding & Missing Date-Range Validation:**
  - Enrollment/assignment actions do not check server-side that `planId` belongs to `gymId` and the target `branchId` (and is active) or enforce `end_date >= start_date` inside the Zod contract when custom dates are submitted.
- **`CONT-05` (`P2`) — Plan Deletion vs Archival Integrity:**
  - Deleting a plan referenced by `memberships` relies on FK constraints (`ON DELETE RESTRICT` vs `CASCADE` must be confirmed in deployed DB); UI hides delete in some states, but server actions should reject hard-deletion whenever any `memberships` row references `plan_id`, allowing `is_active = false` archival only.

---

## 5. Business Rule Enforcement Matrix

*Legend: `Enforced` | `Partially enforced` | `Missing` | `Conflicting`*

### 5.1 Payment Rules

| Proposed Rule | Frontend | Server Action | DB Tx / RPC | DB Constraint | RLS / Guard | Overall Status & Bypass |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Payment amount must be positive (`> 0`)** | Enforced (`> 0` check) | Enforced (`z.number().positive()`) | Missing | Verify in live DB (`CHECK (amount > 0)` in repo `master_schema.sql`) | N/A | **Partially enforced** (verify DB check constraint) |
| **2. Payment cannot exceed verified outstanding balance** | Missing (`RecordPaymentModal` has no cap) | **Broken** (`payments.ts:61-93` queries missing `pending_dues`) | Missing (no atomic RPC) | Missing | N/A | **Missing** (`FIN-01`: arbitrary overpayment allowed) |
| **3. Fully paid memberships must not accept extra payments** | Missing | **Broken** (`lib/utils.ts:105-120` allows `dues === 0`) | Missing | Missing | N/A | **Missing** (`FIN-01`) |
| **4. Advance payments / excess credits unsupported until designed** | Partially enforced (no advance UI) | Missing (no rejection of credit/overpay) | Missing | Missing | N/A | **Missing** |
| **5. Repeated submissions / retries must not create duplicates** | Partial (`loading` state only; no `idempotencyKey` sent) | **Broken** (omits `idempotency_key` on insert; racy 10s `SELECT`) | Missing | **Drift** (present in `master_schema.sql`, absent in `supabase_schema.sql`) | N/A | **Missing** (`FIN-02`) |
| **6. Concurrent payment requests cannot exceed balance** | Missing | Missing | Missing (no `FOR UPDATE` lock) | Missing | N/A | **Missing** (`FIN-02`) |
| **7. Validation uses authoritative persisted data, not client totals** | N/A | **Broken** (`pending_dues` absent; `submitMemberUpiPaymentAction` trusts client `amount`/`branchId`) | Missing | Missing | Partially enforced | **Missing** |
| **8. Monetary calculations use reliable precision** | JS `Math.round(x * 100) / 100` | JS `Number` / rounding | N/A | `numeric` in SQL | N/A | **Partially enforced** (safe to represent in paise/numeric, inconsistent JS rounding) |
| **9. Manual recording not presented as bank verification** | Enforced (labels UPI/Cash manually) | `recordPaymentAction` marks `"paid"` directly | N/A | N/A | Missing separation between `record` & `manage` | **Partially enforced** |

### 5.2 Membership & Discount Rules

| Proposed Rule | Frontend | Server Action | DB Tx / RPC | DB Constraint | RLS / Guard | Overall Status & Bypass |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **10. Existing memberships retain agreed contractual fee** | Missing | Missing (no `agreed_fee` stored) | Missing | Missing | N/A | **Missing** (`FIN-04`) |
| **11. Editing plan price does not change existing obligations** | Missing | Missing (`plans.ts` updates `membership_plans.price` directly) | Missing | Missing | N/A | **Conflicting** (`FIN-04`: reads join live plan price) |
| **12. Discounts must be validated and persisted** | Partial (notes text in QuickEnroll) | **Missing** (written to `notes` string only) | Missing | Missing | N/A | **Missing** (`FIN-03`) |
| **13. Discounts cannot exceed applicable fee** | Partial | **Missing** (no server validation) | Missing | Missing | N/A | **Missing** (`FIN-03`) |
| **14. Outstanding dues reflect agreed fees and recorded payments** | Conflicting across pages | **Broken** (ignores discounts, live plan price, `pending_dues` absent) | Missing | Missing | N/A | **Conflicting** (`FIN-03`, `FIN-04`, `FIN-05`) |
| **15. Renewal does not silently erase previous unpaid balances** | **Conflicting** (Dashboard/Members/Profile hide expired dues) | Missing | Missing | Missing | N/A | **Conflicting** (`FIN-05`, F7) |
| **16. Assignments do not create unintended duplicate active contracts** | Partial | Partial (not transactional; `manageMembershipAction` can reactivate old rows) | Missing | Verify partial unique index in live DB | N/A | **Partially enforced** (`CONT-01`, `CONT-02`) |
| **17. Invalid membership date ranges rejected (`end >= start`)** | Partial | Partial (`manageMembershipAction` doesn't block all invalid state transitions) | Missing | Verify `CHECK (end_date >= start_date)` | N/A | **Partially enforced** |
| **18. Plans referenced by historical contracts not destructively deleted** | Partial (Archive UI) | Partial | Missing | FK constraint (`ON DELETE RESTRICT`) unverified in live DB | `plans:manage` | **Partially enforced** (`CONT-05`) |

### 5.3 Financial Record Rules

| Proposed Rule | Frontend | Server Action | DB Tx / RPC | DB Constraint | RLS / Guard | Overall Status & Bypass |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **19. Receipts correspond to persisted payment records** | Enforced (reads `payments` row) | Enforced (generates WA/receipt from persisted payment) | N/A | FK `membership_id`/`member_id` | **Broken** (`payments_staff_all` exposes to `trainer`) | **Partially enforced** |
| **20. Unauthorized users cannot access/mutate financials** | Partial UI gating | Partial (`verifyPaymentAction` uses `payments:record`, not `payments:manage`) | N/A | N/A | **Broken** (`payments_staff_all`, `SEC-04`) | **Missing / Broken** (`SEC-02`, `SEC-04`, `SEC-05`) |
| **21. Corrections preserve financial history** | No delete payment UI | `rejectPaymentAction` flips `pending` -> `failed`; no signed adjustment ledger | Missing | Missing | **Broken** (`payments_staff_all` allows `DELETE`) | **Missing** |
| **22. Expenses have valid positive amounts** | Enforced | Enforced (`lib/actions/expenses.ts`) | N/A | Verify `CHECK (amount > 0)` | `expenses:manage` in action (check RLS) | **Partially enforced** |
| **23. Historical imported payments don't inflate current revenue** | Blocked (`BulkImport` CSV omits payments) | Blocked | Missing (`is_historical` flag) | Missing | N/A | **Missing schema support** (`FIN-06`) |
| **24. Unknown financial amounts do not silently become zero** | Partial (`null` handled in Dashboard/Reports KPIs) | **Broken** (`payments.ts` treats missing `pending_dues` as no cap; missing `plan` price coerced `Number(0)`) | Missing | Missing | N/A | **Conflicting** |
| **25. Dashboard, Reports, Follow-ups, Profile agree on equivalent definitions** | **Conflicting** | **Conflicting** | N/A | N/A | **Broken** (trainer leaks on 3 pages) | **Conflicting** (`FIN-05`) |

---

## 6. Database Integrity & Repo-vs-Deployed Schema Findings

> **Verification Boundary Note:** No live connection or mutation was executed against production Supabase (`tests/helpers/supabase-test-client.ts` reads `.env.local`). All database findings below compare **Repository Migrations** (`v2/supabase/migrations/*.sql`), **`v2/supabase/master_schema.sql`**, **`v2/supabase_schema.sql`** (1,844-line `pg_dump` snapshot), and **Application Code**. Deployed live DB verification remains **Pending Isolated Test DB**.

| Object / Area | `supabase/migrations/*.sql` | `supabase/master_schema.sql` | `supabase_schema.sql` (`pg_dump`) | Application Code Expectation | Drift / Risk (`DB-*`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`memberships.pending_dues`** | **Absent** | **Absent** | **Absent** | Queried & decremented by `payments.ts:61-93,141-152` | **`DB-02` (`P0`):** Silent query error disables all server overpayment caps. |
| **`memberships.agreed_fee` & `discount_amount`** | **Absent** | **Absent** | **Absent** | Needed by QuickEnroll, Assign, Renew, Dashboard, Members, Profile, Follow-ups | **`FIN-03`/`FIN-04` (`P0`):** Discounts lost in `notes`; live plan edits break old dues. |
| **`payments.idempotency_key`** | Defined in `20260912000001` (`lines 307-311`) | Defined (`lines 172,252`) | **Absent** (`lines 621-639`) | Parsed by `payments.ts:29`, explicitly stripped at `lines 118-133` | **`DB-02` / `FIN-02` (`P0`):** Unapplied migration or snapshot drift leaves live inserts unguarded against retries/races. |
| **`branches.phone`** | Absent | Absent / Check | **Absent** (`lines 448-458`) | Written by `branches.ts:33,78` & `onboarding.ts:109-119` | **`DB-03` (`P1`):** Branch create/update fails or errors when `branches.phone` is missing. |
| **`profiles` RLS (`SELECT`)** | `20261015000001:156-157` allows all authenticated users | Check | `lines 1406`: `USING (true)` | `attendance/page.tsx:86-89` reads entire table unscoped | **`SEC-01` (`P0`):** Global cross-tenant PII (`full_name`, `phone`) exposure. |
| **`payments` RLS (`payments_staff_all`)** | `20261015000001:210-214`: `FOR ALL USING (has_branch_access(branch_id))` | `line 712`: same | Check live policy | `capabilities.ts` denies `trainer` & restricts `staff` | **`SEC-02` (`P0`):** Direct SDK bypass lets `trainer` read/insert/update/delete `payments`. |
| **`invitations` RLS (`invitations_staff_all`)** | Check `20261015000001` | `line 679`: `is_gym_staff(gym_id)` | Check live policy | Only `owner`/`manager` hold `invitations:manage` | **`SEC-06` (`P1`):** Non-manager staff can read/mutate invitations directly via SDK if `master_schema` policy is active. |
| **`members_own_update` & `attendance_member_insert_own`** | `20261015000001:235-239` drops `branch_id` & `status = 'active'` check | `line 675`: no column lock on `members` update | Check live policy | Member Portal should only edit safe contact fields & active own-branch attendance | **`SEC-07` (`P1`):** Portal user can mutate own `branch_id`/`status` or check into wrong branch. |
| **Atomic Financial RPCs & Row Locks** | Absent | Absent | Absent | Needed for payment cap + concurrency + enroll/assign/renew atomicity | **`CONT-02` / `FIN-02` (`P0`):** Multi-step REST writes tear under failure/concurrency. |

---

## 7. Prioritized Unique Issue Register

### Priority `P0` — Release Blockers (Must Fix Before First Real Customer Onboarding)

| ID | File Path, Function & Lines | Failure Scenario & Root Cause | Evidence | Fix, Dependencies & Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **`SEC-01`** | `20261015000001:156-157`; `supabase_schema.sql:1406`; `attendance/page.tsx:86-89` | Any signed-in user reads every `profiles` row globally; Attendance page queries `profiles` without gym filter. Root cause: `USING (true)` / authenticated global select policy. | Verified through source & schema inspection | Restrict `profiles` `SELECT` RLS to `auth.uid() = id` OR same-gym staff/member relationship via security-definer helper (`search_path = public`). Join `gym_users`/`profiles` scoped by `gym_id` in `attendance/page.tsx`. **Test:** Gym A user `SELECT * FROM profiles` returns 0 Gym B profiles. |
| **`SEC-02`** | `20261015000001:210-214`; `master_schema.sql:712` | `trainer` (and front-desk `staff`) can `SELECT/INSERT/UPDATE/DELETE` `payments` via Supabase SDK because `payments_staff_all` uses `has_branch_access(branch_id)` for `FOR ALL`. | Verified through source & schema inspection | Split `payments` RLS by capability/role (`SELECT`: `financial:view` or `payments:record`; `INSERT`: `payments:record`; `UPDATE/DELETE`: `owner`/`manager` only, or disallow hard `DELETE` entirely). **Test:** `trainer` SDK `select`/`insert`/`delete` on `payments` fails with RLS error. |
| **`SEC-03`** | `lib/auth/guard.ts:251-256` | Staff with 0 `user_branch_access` rows (or archived branch) silently receive access to **all active branches** in the gym (fail-open). | Verified through source inspection | Fail **closed**: non-owner with empty `branchIds` gets `branchIds = []`, denied branch mutations, and clear empty-branch UI state. **Test:** Unit + integration test confirming 0 `user_branch_access` rows yields `branchIds = []`. |
| **`SEC-04`** | `memberships/page.tsx:29,59-89`; `follow-ups/page.tsx:49,80-100`; `members/[memberId]/page.tsx:15-48`; `members/page.tsx:52-55`; `dashboard/page.tsx:66`; `attendance/page.tsx:80-89`; `staff/page.tsx:12`; `branches/page.tsx:17` | `trainer` triggers SSR `payments` queries and receives `totalPaid`/`dueAmount`/`payments` props; `staff` receives revenue KPIs; `attendance`/`memberships`/`follow-ups`/`members/[id]` omit `gym_id` filters on key queries; `staff`/`branches` pages lack capability guards. | Verified through source inspection | Enforce `hasCapability(role, "financial:view")` before querying `payments` or serializing financial props (`dashboard` aligns `showFinancials` with owner policy); always add `.eq("gym_id", gymId)` + branch filter on every page query; add capability guards to `staff` & `branches` pages. **Test:** SSR render as `trainer` sends `0` payment rows in props. |
| **`SEC-05`** | `lib/actions/payments.ts:197-257,290,316-349`; `lib/actions/attendance.ts:155-195`; `lib/actions/members.ts:20,320`; `lib/actions/memberships.ts:75`; `20261101000001:9-20` | `verifyPaymentAction`/`rejectPaymentAction` check `payments:record` instead of `payments:manage` & lack `branchId`; `submitMemberUpiPaymentAction` & RLS don't validate member's gym/branch/membership; `undoCheckInAction` lacks `gym_id`, `branchId`, `todayIST` & management capability; enroll/assign/renew accept cross-gym `planId`. | Verified through source inspection | Gate verify/reject on `payments:manage` + `targetBranchId`; verify `planId` belongs to `gymId` & active branch; verify `memberId`/`membershipId`/`branchId` ownership in UPI submission + RLS; scope `undoCheckInAction` by `gym_id`, `branch_id`, `todayIST`, and owner/manager (or authorized policy). **Test:** Cross-gym `planId`, `staff` approving payment, and member forging `branchId` all reject. |
| **`SEC-06`** | `app/invite/staff/[token]/client.tsx:40-85`; `app/invite/member/[token]/client.tsx:38-85`; `supabase_schema.sql:48-117`; `master_schema.sql:679` | Logged-in user can accept an invitation meant for another email; member invite acceptance can overwrite existing `members.user_id`; `invitations_staff_all` grants all staff full access in `master_schema.sql`. | Verified through schema & source inspection | Enforce email match (or owner-approved phone OTP policy), add `AND user_id IS NULL` guard on member linking, and restrict `invitations` RLS to `owner`/`manager`. **Test:** Wrong-email session & already-linked member invite fail cleanly. |
| **`FIN-01`** | `lib/actions/payments.ts:61-93,141-152`; `lib/utils.ts:105-120` | `payments.ts` queries non-existent `memberships.pending_dues`, ignores error, skips validation (`F1`). `validatePaymentAmountAgainstDues` returns valid when `dues === 0` (`F2`). | Verified through source & schema inspection | Move payment validation & recording into an atomic PostgreSQL RPC (`record_verified_payment`) locking the `memberships` row (`FOR UPDATE`), computing `outstanding = net_agreed_fee - SUM(paid/partial)`, rejecting `outstanding <= 0` or `amount > outstanding`. Fix `validatePaymentAmountAgainstDues` when `dues <= 0`. |
| **`FIN-02`** | `lib/actions/payments.ts:29,95-133,316-349`; `components/payments/record-payment-modal.tsx:200-209`; `supabase_schema.sql:621-639` | `idempotency_key` omitted on insert & missing from `supabase_schema.sql`; UI sends none; concurrent `recordPaymentAction` (`F3`) or `verifyPaymentAction` lacks CAS / row lock. | Verified through source & schema inspection | Ensure `UNIQUE (gym_id, idempotency_key)` exists in deployed DB; generate client UUID per modal session; persist `idempotency_key` atomically; add `.eq("payment_status", "pending")` (or RPC CAS) in `verifyPaymentAction`. **Test:** Two parallel ₹500 requests against ₹500 balance collect exactly ₹500 total. |
| **`FIN-03`** | `lib/actions/members.ts:20,96-148,320-436`; `lib/actions/memberships.ts:75-151` | Discounts saved only in `notes`, unvalidated (`discount > planPrice` possible), and ignored in all dues queries (`F5`). | Verified through source inspection | Add validated numeric columns `agreed_fee`, `discount_amount` (`0 <= discount <= agreed_fee`), `net_fee` on `memberships`; update all dues calculations to use `net_fee`. |
| **`FIN-04`** | `lib/actions/plans.ts`; `dashboard/page.tsx:351`; `members/page.tsx:163`; `members/[memberId]/page.tsx:85`; `follow-ups/page.tsx:182` | Updating `membership_plans.price` retroactively mutates all existing members' displayed fee & dues (`F6`). | Verified through source inspection | Snapshot `agreed_fee` at `memberships` creation inside DB RPC/trigger; backfill existing `memberships` carefully under owner migration review. |
| **`CONT-01`** | `components/memberships/manage-membership-modal.tsx:124-147`; `lib/actions/memberships.ts:424-431` | Selecting freeze preset adds `freezeDays` to `customEndDate` on client and adds `freezeDays` a second time on server (`+14/+30/+60`); cancelled/renewed contracts can be flipped back to `active`. | Verified through source inspection | Separate `adjust_dates` vs `freeze_days` server-side so server alone adds `freezeDays` to persisted `end_date`; enforce state machine transitions (`active`/`expired` vs terminal `cancelled`/`renewed`). |
| **`CONT-02`** | `lib/actions/members.ts:96-148,320-436`; `lib/actions/memberships.ts:75-151` | Member + membership + payment writes run as separate HTTP queries without transactions and ignore inner errors (`F8`). | Verified through source inspection | Replace multi-step REST mutations with atomic PostgreSQL RPCs (`enroll_member_atomic`, `assign_membership_atomic`, `renew_membership_atomic`). |
| **`DB-02`** | `supabase_schema.sql:621-639` vs `master_schema.sql` & `20260912000001` | Repo schema files disagree on `payments.idempotency_key` and `memberships.pending_dues`. Deployed DB state unverified. | Verified through schema comparison; live DB pending | Audit deployed Supabase schema directly via staging/read-only metadata inspection and produce one reconciled forward migration. |

### Priority `P1` — High-Value Integrity & Consistency Issues

| ID | File Path, Function & Lines | Failure Scenario & Root Cause | Evidence | Fix, Dependencies & Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **`SEC-07`** | `master_schema.sql:675`; `20261015000001:235-239`; `app/portal/[gymId]/*` | Portal user can `UPDATE` `members.branch_id`/`status` directly via RLS, insert cross-branch attendance, or crash portal pages via `.single()` without `gym_id` if enrolled in >1 gym. | Verified through source & schema inspection | Restrict `members_own_update` to safe contact fields (`phone`/`email`/`avatar_url` via column trigger/policy); restore `m.branch_id = attendance.branch_id AND m.status = 'active'` on `attendance_member_insert_own`; filter portal `.eq("gym_id", gymId)` (or branch join). |
| **`FIN-05`** | `dashboard/page.tsx:160,351-355`; `members/page.tsx:50,163`; `members/[memberId]/page.tsx:138`; `follow-ups/page.tsx:85,180` | Each module calculates dues on different contract sets (active-only vs active+expired) and drops expired unpaid balances after renewal (`F7`). | Verified through source inspection | Define one shared `member_contract_balances` SQL view/RPC summing unpaid balances across all unpaid/active/expired contracts per owner policy. |
| **`FIN-06`** | `components/payments/record-payment-modal.tsx:208`; `payments` schema | Partial payment entered via `RecordPaymentModal` is hardcoded `paymentStatus: "paid"`; no `is_historical` flag exists for migrated payments (`F10`), and no refund/adjustment ledger offsets exist. | Verified through source inspection | Compute `payment_status` (`partial` vs `paid`) server-side inside payment RPC based on remaining balance; add `is_historical` / `source` column before any financial bulk migration. |
| **`DB-03`** | `lib/actions/branches.ts:33,78`; `lib/actions/onboarding.ts:109-119`; `supabase_schema.sql:448-458` | Actions write `branches.phone`, which does not exist in `supabase_schema.sql`. | Verified through source & schema inspection | Add `branches.phone` in reconciled migration or confirm deployed column. |
| **`CONT-03`** | `members/page.tsx:135,149-151`; `follow-ups/page.tsx:183` | Trial classification checks plan name/duration heuristics differently per page; `members/page.tsx` uses host `new Date()` instead of IST. | Verified through source inspection | Standardize IST helper (`getTodayIST()`) across all server pages and align trial status rule (`is_trial` or plan flag) with owner decision. |

### Priority `P2` — Hardening & Operational Polish

| ID | File Path, Function & Lines | Failure Scenario & Root Cause | Evidence | Fix, Dependencies & Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **`CONT-04`** | `lib/actions/memberships.ts`, `lib/actions/members.ts`, `lib/validations/memberships.ts` | Custom membership date ranges lack universal `end_date >= start_date` validation in every path. | Verified through source inspection | Enforce `end_date >= start_date` in Zod + DB `CHECK` constraint. |
| **`CONT-05`** | `lib/actions/plans.ts` | Plan hard-delete must remain blocked whenever any historical `memberships` row references `plan_id`. | Verified through source inspection | Verify `ON DELETE RESTRICT` FK on `memberships.plan_id` and return a clear archival message from `deletePlanAction`. |

---

## 8. Recommended Dependency-Based Correction Batches

1. **Batch A — Deployed DB Audit + Core Security & RLS Hardening (`DB-02`, `SEC-01`..`SEC-07`, `DB-03`):**
   - Inspect live staging/deployed DB schema against `master_schema.sql` & `supabase_schema.sql`.
   - Fix `profiles_select` global read, split `payments` RLS by capability (`payments_staff_all` removal), fix `invitations` & `members_own_update` & `attendance_member_insert_own` RLS, fix `guard.ts` fail-closed empty branch logic, enforce page/action capability & `gym_id`/`planId`/`branchId` checks, and patch invitation acceptance & portal `.single()` filter.
2. **Batch B — Contractual Pricing, Discounts, Atomicity & Payment RPC (`FIN-01`..`FIN-04`, `CONT-01`, `CONT-02`):**
   - Add `agreed_fee`, `discount_amount` (`CHECK`), `net_fee`, and `payments.idempotency_key` (`UNIQUE (gym_id, idempotency_key)`).
   - Implement atomic PostgreSQL RPCs with `FOR UPDATE` row locking (`record_verified_payment`, `verify_pending_payment`, `enroll_member_atomic`, `assign_membership_atomic`, `renew_membership_atomic`).
   - Fix `validatePaymentAmountAgainstDues` (`dues <= 0`), client `idempotencyKey` generation, and double-freeze addition in `ManageMembershipModal` / `manageMembershipAction`.
3. **Batch C — Unified Financial Definitions, Renewals & Reporting Alignment (`FIN-05`, `FIN-06`, `CONT-03`..`CONT-05`):**
   - Align Dashboard, Members, Member Profile, and Follow-ups around one server-backed contract balance view (`pending_dues`), fix `RecordPaymentModal` `partial` status auto-derivation, add `is_historical` flag before historical payment import, and replace `new Date()` in `members/page.tsx` with IST utilities.

---

## 9. Business Decisions Requiring Owner Approval

1. **Front-Desk `staff` Financial Visibility (`SEC-04`):** Should `staff` (who holds `payments:record` in `capabilities.ts` to collect fees at the desk) see gym-wide monthly revenue and pending dues on Dashboard (`dashboard/page.tsx:66`) and Members (`members/page.tsx:131`), or should `"financial:view"` strictly gate all totals?
2. **Renewal with Unpaid Prior Balance (`FIN-05` / `F7`):** When a member renews while owing dues on their expired contract, should unpaid balances remain visible and payable per-contract (and be aggregated in Member Profile / Dashboard / Follow-ups), or be explicitly carried forward?
3. **Freeze Limits & Early Renewal Rules (`CONT-01`):** Define allowed maximum freeze days, who may freeze/extend (`manager`/`owner` vs `staff`), and whether `cancelled` contracts can ever be re-opened or require a new assignment.
4. **Trial Classification (`CONT-03`):** Define whether "Trial" is an explicit plan flag (`membership_plans.is_trial`), membership type, or `duration_days` threshold (currently `<= 14 || name includes "trial"` in `members/page.tsx` vs name-only in `follow-ups/page.tsx`).
5. **Invitation Identity Binding (`SEC-06`):** For Indian gym members who may not use matching login emails, should member portal linking enforce exact email match or a verified phone OTP / Gym-issued one-time code, while strictly enforcing email match for staff invitations?
6. **Undo Check-In & Payment Verification Authority (`SEC-05`):** Confirm whether `undoCheckInAction` is `owner`/`manager` only or also allowed for `staff` on `todayIST`, and confirm `verifyPaymentAction` / `rejectPaymentAction` requires `"payments:manage"` (`owner`/`manager` only).

---

## 10. Verification Baseline, Coverage Tracker & Required Tests

### 10.1 Repository Baseline Verification (Verified on `ui/prelaunch-refinement`, HEAD `06fdd44`)

- `npm run typecheck` (`tsc --noEmit`): **Passed (`0` errors)**.
- `npm run test:unit`: **39/40 test files passed (`355/358` tests passed)**; only failures are 3 pre-existing SSR `createPortal` assertions in `tests/unit/setup-onboarding-modal.test.ts`.
  - *Gap noted:* `tests/unit/payment-idempotency.test.ts` tests an in-memory `Map` mock and does **not** exercise `recordPaymentAction`.
- `npm run lint -- --quiet`: **25 pre-existing errors (`0` warnings)** in untouched pre-sprint files (`components/memberships/bulk-assign-modal.tsx`, `lib/theme.ts`, `tests/unit/bulk-assignment.test.ts`, `tests/unit/member-import.test.ts`, `tests/unit/plans.test.ts`).
- `npm run test:integration` / `npm run test:e2e`: **Not executed** (boundary enforced: `tests/helpers/supabase-test-client.ts` reads `.env.local`, and mutation/RLS tests must run only against an explicitly isolated test Supabase instance).

### 10.2 Audit Coverage & Pending Deployed Verification

- **Inspected in full/depth:** `proxy.ts`, `lib/supabase/middleware.ts`, `lib/supabase/server.ts`, `lib/auth/*` (`guard.ts`, `capabilities.ts`, `roles.ts`, `invitations.ts`, `trial.ts`, `redirect.ts`), `lib/actions/*` (`auth.ts`, `onboarding.ts`, `payments.ts`, `memberships.ts`, `members.ts`, `plans.ts`, `attendance.ts`, `expenses.ts`, `invitations.ts`, `branches.ts`, `gym.ts`), `lib/utils.ts`, `lib/validations/memberships.ts`, `app/app/[gymId]/*` (`layout.tsx`, `dashboard`, `members`, `members/[memberId]`, `memberships`, `payments`, `expenses`, `attendance`, `follow-ups`, `reports`, `staff`, `branches`, `settings`), `app/portal/[gymId]/*`, `app/invite/*`, key payment/membership modals, and `supabase/master_schema.sql`, `supabase_schema.sql`, all 8 `supabase/migrations/*.sql`, `fix_rls_recursion.sql`, and unit/integration test harnesses.
- **Pending Verification (Requires Isolated Test DB):** Live deployed PostgreSQL column definitions (`idempotency_key`, `branches.phone`, `pending_dues`), actual deployed RLS policy definitions vs repo snapshots, `SECURITY DEFINER` function `search_path`/grants in production Postgres, concurrency/race tests, and `expenses` / `follow_ups` / `storage` RLS checks against a real Supabase instance.

### 10.3 Required Regression & Security Tests (To Implement During Fix Batches)

1. **Payment Cap & Concurrency Integration Tests (Isolated DB):**
   - Overpayment rejection (`₹800` against `₹500` dues -> rejected).
   - Fully paid rejection (`dues === 0` -> rejected).
   - Concurrent `Promise.all` twin `₹500` payments vs `₹500` dues -> 1 succeeds, 1 rejects, balance `= ₹0`.
   - Same `idempotency_key` replay -> returns existing payment, 1 row persisted.
   - Concurrent `verifyPaymentAction` -> single approval, single balance decrement.
2. **Contract Snapshot & Lifecycle Tests:**
   - Discount (`₹500` off `₹1,500`) + `₹1,000` payment -> `net_fee = ₹1,000`, `outstanding = ₹0`.
   - Plan price edit (`₹1,500 -> ₹2,000`) -> existing `memberships.agreed_fee` unchanged at `₹1,500`.
   - Freeze `7` days -> `end_date` advances `+7` days (not `+14`); `cancelled` contract cannot be flipped to `active`.
   - Simulated mid-transaction payment failure -> whole enroll/assign/renew rolls back cleanly.
3. **Cross-Tenant, Role & Portal Security Tests:**
   - Authenticated Gym A user querying `profiles` returns 0 Gym B profiles.
   - `trainer` direct SDK `SELECT/INSERT/UPDATE/DELETE` on `payments` fails via RLS.
   - Non-owner with 0 `user_branch_access` rows fails closed (`branchIds = []`).
   - `staff` invoking `verifyPaymentAction` / `undoCheckInAction` / cross-gym `planId` rejects cleanly.
   - Wrong-email user or already-claimed member invite rejects cleanly.
