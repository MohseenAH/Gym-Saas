# GymApra V2 — Pass 2: Operational Workflow, Database Synchronization & Performance Audit

**Target Branch:** `ui/prelaunch-refinement` (`HEAD` `06fdd44`, working directory `v2/`)  
**Audit Scope:** Read-only operational workflow, database synchronization, data migration, business-logic consistency, and backend performance audit. Cross-references Pass 1 ([GYMAPRA_SECURITY_FINANCE_AUDIT.md](file:///c:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/GYMAPRA_SECURITY_FINANCE_AUDIT.md)) instead of duplicating security/financial vulnerability writeups.  
**Operational Rule Applied:** Strictly read-only inspection of source code, SQL schemas/migrations, and baseline test outputs. Zero code/schema/database edits; zero connections or mutations executed against production Supabase.

---

## 1. Executive Summary & Readiness Assessments

While GymApra V2's UI workflows are cleanly structured across all 10 operational modules, **core daily operational workflows fail or drift out of sync due to schema/code mismatches, swallowed multi-step errors, `localStorage`-only persistence for operational records, missing cross-route cache invalidation, and unpaginated query/refresh waterfalls.**

### Newly Discovered Pass 2 Issues Summary
- **`P0` (Critical data-loss / broken workflow / runtime blocker): 3** (`WF-01`, `SYNC-01`, `REL-01`)
- **`P1` (Core operational, migration, sync, or performance blocker): 11** (`WF-02`, `WF-03`, `WF-04`, `SYNC-02`, `SYNC-03`, `SYNC-04`, `MIG-01`, `MIG-02`, `PERF-01`, `PERF-02`, `LOGIC-01`)
- **`P2` (Important hardening / index / test debt): 5** (`PERF-03`, `WF-05`, `SYNC-05`, `LOGIC-02`, `TEST-01`)
- **Total new Pass 2 issues: 19** (deduplicated against Pass 1 `SEC-*`, `FIN-*`, `CONT-*`, `DB-*`)

### Operational Readiness Assessments

| Operational Context | Verdict | Rationale & Blocking Factors |
| :--- | :--- | :--- |
| **1. Fictional-Data Demonstration** | **CONDITIONALLY SAFE** | Use an owner account already provisioned via `create_owner_account` (signup flow) with synthetic records. Avoid testing `/onboarding` directly (`WF-01`), archived branch restore (`WF-02`), freeze presets (`CONT-01`), or discounted dues (`FIN-03`), and confirm whether `memberships.pending_dues` exists in the demo DB (`SYNC-01`) so `/payments` loads. |
| **2. Assisted Customer Data Migration** | **NOT SAFE (BLOCKED)** | Existing Bulk Import (`MIG-01`, `MIG-02`) supports only 4 basic member CSV columns (`Full Name, Phone, Email, Notes`), lacks `joining_date`, plan contracts, expiry dates, `agreed_fee`, `opening_paid`, `opening_balance_due`, and provenance flags, leaves `errors[]` unpopulated, and lacks `(gym_id, phone)` DB uniqueness. Real gyms migrating from Excel cannot preserve active/expired memberships or opening dues without custom backend migration support (Group D) + Batch A/B fixes. |
| **3. Normal Multi-Tenant Production Operations** | **NOT SAFE (BLOCKED)** | Blocked by Pass 1 `P0` RLS/financial defects plus Pass 2 `P0`/`P1` operational blockers: `/onboarding` infinite redirect loop (`WF-01`), missing `pending_dues` crashing/disabling Payments (`SYNC-01`), swallowed enrollment/payment/renewal failures (`REL-01`), branch archive/restore deadlock (`WF-02`), device-bound `localStorage` offers/follow-ups/scripts (`SYNC-03`), missing `revalidatePath` stale UI (`SYNC-04`), and 18–20 query Attendance waterfalls (`PERF-01`). |

---

## 2. Core Operational Workflow Findings

### A. Authentication, Onboarding & Workspace Setup
- **Signup (`app/signup/page.tsx` -> `signupOwnerAction`, `lib/actions/auth.ts:17-126`)**: Works cleanly when the RPC `create_owner_account` (`supabase_schema.sql:145-205`, `master_schema.sql:323-389`) runs in a single `SECURITY DEFINER` transaction (`profiles` -> `accounts` (`starter`, 14d trial) -> `gyms` -> `branches` ("Main Branch", no `phone`) -> `gym_users` (`owner`)).
- **Onboarding (`app/onboarding/page.tsx` -> `completeOnboardingAction`, `lib/actions/onboarding.ts:16-182`) — CRITICAL DEADLOCK (`WF-01`)**:
  - `completeOnboardingAction` runs 5 sequential client RLS operations (`profiles` -> `accounts` (`pro`, 60d) -> `gyms.insert` -> `branches.insert({ ..., phone })` -> `gym_users.insert`) outside a transaction.
  - `public.gyms` has **NO `INSERT` RLS policy** (`supabase_schema.sql:1276-1288`, `20260922000002:90-108`, `master_schema.sql:580-600`), AND `branches` has **no `phone` column** (`supabase_schema.sql:448-458`, `20260922000001:28-38`).
  - After Step B inserts `accounts`, Step C (`gyms.insert`) fails under RLS. The `catch` fallback calls `create_owner_account`, which checks `SELECT id INTO v_account_id FROM accounts WHERE owner_id = v_user_id` (`supabase_schema.sql:169-178`). Finding the newly orphaned `accounts` row, the RPC returns `{ account_id, gym_id: null, branch_id: null }` **with zero error** and without creating `gyms`, `branches`, or `gym_users`.
  - `onboarding.ts:174-181` then redirects to `/dashboard` -> `resolvePostLoginRedirect` (`lib/auth/redirect.ts:36-173`) sees 0 gyms and returns `/onboarding` -> **permanent infinite redirect loop** requiring manual SQL deletion of the orphaned `accounts` row.
- **Additional Onboarding Drift (`WF-05`)**: `pilotCode` (`onboarding-form.tsx:122`, `onboarding.ts:13,22`) is silently discarded; fallback ignores custom `branchName`; signup (`starter` 14d) contradicts onboarding (`pro` 60d); `guard.ts:209-237` creates an in-memory `"default-${gymId}"` non-UUID branch ID if auto-inserting `"Main Branch"` fails.

### B. Members & Membership Lifecycle (Field-Level Trace & Ergonomics)

| Flow | Form Field (`Component`) | Validation (`Client` / `Zod`) | Server Action | DB Column | Retrieval | Sync Status / Defect |
|---|---|---|---|---|---|---|
| **Add Member** (`QuickEnrollModal`) | `fullName` (`:650`) | `min 2`, `max 100` / `min(2)` (`members.ts:12`) | `quickEnrollMemberAction` (`members.ts:26-222`) | `members.full_name` | `members/page.tsx:38`, `[memberId]/page.tsx:32` | Synced |
| Add Member | `phoneCode` + `phoneLocal` (`:672`) | `>=10` digits / `normalizeIndianPhone` (`utils.ts:164-221`) | `quickEnrollMemberAction` | `members.phone` | `members/page.tsx:38` | `COUNTRY_CODE_OPTIONS` allows `+1/+44/+971/+65/+61` (`member-form-utils.ts:3-10`), yet server rejects non-Indian numbers (`SYNC-02`) |
| Add Member | `sameAsPhone` / `whatsappLocal` (`:690,718`) | None | **Omitted** (`:338-351`) | **None** | N/A | **UI-only** (`members` lacks `whatsapp_phone`) |
| Add Member | `email`, `branchId`, `notes` | Email regex, UUID, `max(500)` | `quickEnrollMemberAction` | `members.{email, branch_id, notes}` | `members/page.tsx:38` | Synced |
| Add Member | `gender`, `DOB`, `emergencyContact` (`:828-886`) | Disabled in UI | **None** | **None** | N/A | **DB sync pending** (`SYNC-02`) |
| Add Member | `planId`, `startDate` (`:938,968`) | UUID, `YYYY-MM-DD` | `quickEnrollMemberAction` | `memberships.{plan_id, start_date, end_date}` | `memberships/page.tsx:75` | No separate `joining_date` (uses `members.created_at`) |
| Add Member | `discount` (`:988`) | Client `0..planPrice` / `min(0)` | `quickEnrollMemberAction` (`:121,144`) | **None** (appended to `notes` only) | Ignored by all pages | **Broken (`FIN-03`)**: discounted full-paid enrollments show discount as pending dues |
| Add Member | `paymentStatus`, `amountPaid`, `paymentMethod` | Client + Zod | `quickEnrollMemberAction` (`:130-147`) | `payments.{amount, payment_method, payment_status, payment_date}` | `payments/page.tsx:68` | Missing `agreed_fee`, `reference`/`utr`, `idempotency_key`; payment insert errors ignored (`REL-01`) |
| **Edit Member** (`EditMemberModal`) | `fullName`, `phone`, `email`, `branchId`, `status`, `notes` | Client + `updateMemberSchema` (`members.ts:224-233`) | `updateMemberAction` (`members.ts:237-292`) | `members.{full_name, phone, email, branch_id, status, notes}` | `members/page.tsx:38` | Changing `branch_id` leaves `members.gym_id` & child `memberships.branch_id` stale (`WF-03`); `whatsapp`, `gender`, `DOB`, `emergency` unsynced (`SYNC-02`); `updateMemberSchema` lacks `.max(500)` on `notes` |
| **Renew** (`RenewMembershipModal`) | `planId`, `startDate`, `amountPaid`, `paymentMethod`, `notes` | `renewMembershipSchema` (`members.ts:294-303`) | `renewMembershipAction` (`members.ts:307-453`) | `memberships.*`, `payments.*` | `memberships/page.tsx:75`, `[memberId]/page.tsx:41` | `payment_date` forced to `todayIST`; errors swallowed (`REL-01`); `handleRenewalSuccess` hardcodes `paymentStatus: "paid"` on receipt (`LOGIC-02`) |
| **Assign** (`AssignMembershipModal`) | `memberId`, `planId`, `startDate`, `amountPaid`, `paymentMethod`, `notes` | `assignMembershipSchema` (`validations/memberships.ts:7-16`) | `assignMembershipAction` (`memberships.ts:46-167`) | `memberships.*`, `payments.*` | `memberships/page.tsx:75` | Payment error swallowed (`REL-01`); no `discount`, `agreed_fee`, or `idempotency_key` |
| **Plans** (`PlanFormModal`) | `name`, `branchId`, `durationDays`, `price`, `description`, `isActive` | `plans.ts` Zod | `createPlanAction`, `updatePlanAction`, `togglePlanAction`, `deletePlanAction` | `membership_plans.*` | `memberships/page.tsx:52-55` | Versioning in `updatePlanAction` (`plans.ts:137-173`) is non-atomic, ignores archive error, omits `revalidatePath`, and splits active subscriber counts (`LOGIC-01`) |

- **Normal "Full Payment" Ergonomics & Silent Failure Risk (`WF-03`, `REL-01`):** Enrolling a member with full payment runs **5–6 auth guard queries + 7 sequential DB queries** (`members` phone check -> redundant `gyms` name query -> `members.insert` -> `membership_plans` -> `memberships.insert` -> `payments.insert` -> `invitations.insert`) with zero transaction wrapping. If `memberships.insert` or `payments.insert` fails, `quickEnrollMemberAction` returns `{ success: true }` and constructs a WhatsApp receipt claiming payment succeeded; if `invitations.insert` fails, it still returns an unpersisted `inviteUrl`.

### D. Payments, Receipts & Expenses (Operational Completeness)
- `payments/page.tsx:69` embeds `memberships(..., pending_dues, ...)` in `paymentsQuery` (and `portal/payments/page.tsx:60,67` selects `pending_dues`). Because `memberships.pending_dues` is absent from all SQL schemas (`DB-02`), an unmigrated DB fails `paymentsRes` completely and renders an empty ledger (`SYNC-01`).
- `RecordPaymentModal` (`record-payment-modal.tsx:208`) sends `paymentStatus: "paid"` unconditionally (even for partial dues collection, `LOGIC-02`), lacks `idempotencyKey`, and runs 5 guard queries + 4–5 sequential queries (`members` -> `memberships` -> `payments` duplicate check -> `payments.insert` -> `memberships.update(pending_dues)`), ignoring the final update error (`payments.ts:145-151`).
- `createExpenseAction`, `updateExpenseAction`, and `deleteExpenseAction` (`lib/actions/expenses.ts:85-86,126-127,160-161`) revalidate `/expenses` and `/expenses/all` only, leaving `/reports` stale (`SYNC-04`). `ExpenseOverviewClient` (`expense-overview-client.tsx:100,109`) ignores `initialSelectedBranchId` and initializes UI branch state to `"all"` despite `expenses/page.tsx` pre-filtering SQL by `selectedBranchId`.

### E. Attendance — High-Frequency Workflow
- See Section 5 for full trace and per-check-in query quantification (`PERF-01`, `WF-04`).

### F. Follow-ups, Scripts & Offers
- **Supabase-persisted:** Only the read-only candidate queue (`members`, `memberships` `active`/`expired`, `membership_plans`, `payments` `paid`/`partial`) plus downstream payment (`recordPaymentAction`) and renewal (`renewMembershipAction`) writes hit Supabase, alongside `notices` (`lib/actions/notices.ts`).
- **`localStorage`-only (Lost across browsers/devices, `SYNC-03`):**
  1. Follow-up status pills & logs: `gymapra_followup_status_map`, `gymapra_followup_${memberId}`, `gymapra_followup_logs_${gymId}` (capped at 150 entries, `follow-ups-client.tsx:169-189,439-473`).
  2. WhatsApp scripts: `gymapra_followup_scripts` (`follow-ups-client.tsx:191-200,547-580`), **not even scoped by `gymId`**.
  3. Promotional offers: `gymapra_offers_${gymId}` (`plans-manager-client.tsx:35-109,278-305`, `offer-form-modal.tsx:155`), **never applied or validated** by `quickEnrollMemberAction`, `assignMembershipAction`, or `renewMembershipAction`.
- **Inactivity detection:** Completely absent from Follow-ups (`follow-ups/page.tsx` never queries `attendance`).

### G. Staff, Branches & Settings
- **Staff (`app/app/[gymId]/staff/client.tsx`, `lib/actions/invitations.ts`):**
  - Post-invite branch assignment editing (`user_branch_access`) and invitation resend / copy-link are **unsupported** (`token_hash` only in DB; `client.tsx:1020-1021`).
  - `createStaffInvitationAction` (`invitations.ts:93-102`) builds `${cleanPhone}@wa.invite` and a WhatsApp link from `phone`, yet **omits `phone` from `.insert(...)`** even though `invitations.phone` exists (`supabase_schema.sql:523`) and `staff/page.tsx:27` selects it (`SYNC-03`).
- **Branches (`branches/page.tsx`, `lib/actions/branches.ts`, `lib/auth/guard.ts` — `WF-02`):**
  - `guard.ts:108,110` selects only `id, name, address, city, is_active` with `.eq("is_active", true)`. Because `branches/page.tsx:20,136-143` builds `branchList` from `authContext.branches`:
    - `phone` is always `undefined` (and `branches.phone` is missing from `supabase_schema.sql:448-458`, `DB-03`).
    - `whatsappPhone` (`branch-form-dialog.tsx:26,518-526`) is not sent or persisted.
    - `isMain` (`Boolean(b.is_main)`) is always `false`.
    - **Archived branches (`is_active = false`) never appear in `Archived (N)` and cannot be restored**, because `updateBranchAction` passes `targetBranchId` to `getAuthorizedActionContext`, which rejects any branch not in active `context.branchIds` (`guard.ts:306`). Also `updateBranchAction` lacks server-side protection against archiving a branch with active members/staff or the primary branch.
- **Settings (`settings/page.tsx`, `components/settings/settings-view-client.tsx`, `lib/actions/gym.ts`, `lib/theme.ts`):**
  - Only `gyms.name`, `gyms.phone` (`updateGymProfileAction`), and `accounts.trial_ends_at`/`subscription_tier` (`redeemPilotCodeAction`) persist to Supabase.
  - `gyms.email` & `gyms.address` exist in `supabase_schema.sql:509-510` but are omitted from `guard.ts:93` and `updateGymProfileAction`; `logo_url`, UPI/bank details, receipt footer, and notification toggles lack schema/actions (`SYNC-05`, `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` §8.5).
  - Theme selection (`lib/theme.ts:109,121`) persists only in `localStorage` (`"gymapra_theme"`), resetting across devices (`SYNC-03`).

### H. Dashboard & Reports
- See Sections 6 and 7 for unbounded queries, client-side aggregation, and calculation conflicts (`PERF-02`, `LOGIC-01`).

---

## 3. Database Synchronization & Cross-Device Persistence Summary

1. **Missing / Drifting DB Columns Referenced in App Code:**
   - `memberships.pending_dues` (`SYNC-01` / `DB-02`, `P0`): Read/updated in `payments.ts`, `payments/page.tsx`, `portal/payments/page.tsx` — missing from all SQL files.
   - `branches.phone` (`WF-02` / `DB-03`, `P1`): Inserted/updated in `onboarding.ts:114` and `branches.ts:33,78` — missing from `supabase_schema.sql:448-458` and migrations.
   - `members.{gender, date_of_birth, address, whatsapp_phone, emergency_contact_name, emergency_contact_phone, joining_date}` (`SYNC-02`, `P1`).
   - `memberships.{agreed_fee, discount_amount, net_fee}` & `payments.{idempotency_key, is_historical, reference}` (`FIN-02`, `FIN-03`, `FIN-04`, `MIG-01`).
   - `attendance.{is_override, override_reason}` (`WF-04`, `P1`).
   - `invitations.phone` write omitted (`invitations.ts:93-102`) despite column existing (`SYNC-03`).
   - `gyms.{email, address}` unexposed in `guard.ts`/`Settings`; `gyms.{logo_url, receipt_footer, upi_id}` unmodeled (`SYNC-05`).
2. **Browser-Local Only Features Lost Across Devices (`SYNC-03`, `P1`):**
   - Follow-up statuses & logs (`gymapra_followup_*`), WhatsApp scripts (`gymapra_followup_scripts`), Promotional offers (`gymapra_offers_${gymId}`), Onboarding checklist dismissal (`sessionStorage` / `localStorage`), and Theme (`gymapra_theme`).
3. **Cross-Page Stale State After Mutations (`SYNC-04`, `P1`):**
   - `next.config.ts:16-18` sets `experimental.staleTimes.dynamic = 30`, caching RSC navigations for 30s unless `revalidatePath` runs on the server.
   - Zero `revalidatePath` calls exist in `payments.ts`, `members.ts`, `memberships.ts`, `plans.ts`, `branches.ts`, `gym.ts`, `invitations.ts`, or `notices.ts`. `expenses.ts` omits `/reports` & `/dashboard`; `attendance.ts` omits `/dashboard` & `/reports` (and `memberSelfCheckInAction` has none); `bulk-assign-modal.tsx` delegates refresh to parent callbacks; Bulk Import `"Return to Dashboard"` skips `router.refresh()`.

---

## 4. Quick Data Migration Assessment (`MIG-01`, `MIG-02`)

### 4.1 Exact Audit of Current Bulk Import Implementation
- **Supported Format (`components/members/bulk-import-modal.tsx:416-425,972`):** Strictly `.csv` (`MAX_IMPORT_FILE_BYTES = 2MB` client-only, `MAX_IMPORT_ROWS = 500` client & server). `package.json` contains **0** CSV/Excel packages (no `xlsx`, `exceljs`, `papaparse`); `.xlsx`/`.xls` files are rejected upfront.
- **Template & Headers (`bulk-import-modal.tsx:37-42`, `members.ts:543-567`):** `Full Name`, `Phone`, `Email`, `Notes` (also accepts `"Email Address"`, `"Note"`).
- **CSV Parsing (`parseCsv`, `lib/utils.ts:240-306`):** Handles RFC-4180 quotes and `""`, ignores `\r` before `\n`, trims fields/headers, skips blank lines. **Defects:** (1) Does not strip `\uFEFF` BOM itself (caller `validateCsvStructure` must strip it, so a round-tripped BOM CSV exported by `downloadCSV` would corrupt header 0 if passed directly to `parseCsv`); (2) an unescaped `"` inside an unquoted field enters quote mode; (3) bare `\r`-only line endings collapse rows.
- **Phone & Duplicate Checks (`normalizeIndianPhone`, `utils.ts:164-221`; `members.ts:534-652,732-802`):** Strictly enforces Indian 10-digit mobile numbers (`/^[6-9]\d{9}$/`, stripping `+91`/`0`). Checks duplicates in-file and via `SELECT ... FROM members INNER JOIN branches` across `context.gymId`. **Risk:** `members` has **no `UNIQUE (gym_id, phone)` constraint** (`supabase_schema.sql:895` has non-unique `idx_members_phone`), so concurrent imports can still double-insert despite `23505` retry code at `members.ts:824`.
- **Execution & Partial Failure (`members.ts:818-845`, `bulk-import-modal.tsx:490-545`):** Inserts `members` only in chunks of `100`. `BulkImportExecutionResult.errors[]` (`members.ts:488`) is **never populated**; on non-`23505` chunk failure, stops remaining chunks immediately while reporting `failedCount` for the failed chunk only. Sequential retries are duplicate-safe against existing phones; `executeInFlightRef` blocks double-clicks. `Return to Dashboard` skips `router.refresh()`.

### 4.2 Comparison of Onboarding Migration Approaches

| Approach | Operational Readiness | Risks & Engineering Cost | Recommendation |
| :--- | :--- | :--- | :--- |
| **1. Current 4-Column CSV Directory Import** | Ready now for contacts only | Members land as `Unassigned`, lose original joining dates, have no active/expired plans, and no opening balances. | Insufficient alone for real gym onboarding. |
| **2. Native `.xlsx` Browser/Server Upload + Full Engine** | Not built | Requires adding & sandboxing `exceljs` (zip bomb/formula/multi-sheet hardening) + expanded backend. | Unnecessary complexity for Pune assisted onboarding. |
| **3. Assisted Excel-to-Standardized-CSV Conversion + Contract-Aware RPC** | **Recommended Minimum** | GymApra team converts each gym's Excel/register to a strict UTF-8 CSV template during assisted onboarding; a single transactional RPC writes `members` + `memberships` (active/expired) + opening settlement metadata (no current-month revenue inflation). | **Lowest complexity, highest financial & operational reliability.** |

### 4.3 Minimum Contract-Aware Migration Requirements & Standardized Template
To onboard a gym cleanly without corrupting Dashboard/Reports revenue:
1. **Schema Prerequisites (`Batch A/B` + `Group D`):**
   - `UNIQUE (gym_id, phone)` on `members` + nullable `members.joining_date DATE`, provenance `import_batch_id UUID` / `import_source TEXT`.
   - On `memberships`: `agreed_fee NUMERIC`, `discount_amount NUMERIC` (default `0`), `net_payable NUMERIC`, and `import_opening_paid NUMERIC` (or `payments` rows flagged `is_historical = true` excluded from live `Dashboard`/`Reports` collection sums!), leaving unknown historical balances as `NULL` rather than coercing to `0`.
   - Auto-classify imported contracts using IST `todayIST`: `expiry_date < todayIST` -> `status = 'expired'`, `expiry_date >= todayIST` -> `status = 'active'`.
2. **Standardized 11-Column CSV Template (Assisted Excel -> CSV Export):**
   - Headers: `Full Name, Phone, Email, Notes, Joining Date, Membership Plan, Start Date, Expiry Date, Agreed Fee, Amount Paid, Balance Due`
   - Validation invariant when plan + fee supplied: `Agreed Fee >= 0`, `Amount Paid >= 0`, `Balance Due = Agreed Fee - Amount Paid` (or blank if unknown -> `NULL`, never `0`). Dates strictly `YYYY-MM-DD`.

| Raw Gym Register Row | Mapped Standardized CSV Row | System Resulting State |
| :--- | :--- | :--- |
| Active cash member joined Jan, 3M ₹3,000 (₹500 discount, paid ₹2,500) | `Aarav Sharma, 9876543210, , Knee note, 2026-01-15, Quarterly, 2026-11-01, 2027-01-31, 2500, 2500, 0` | `members.joining_date = 2026-01-15`; active contract `net_payable = 2500`, `opening_paid = 2500`, `dues = 0`; MTD revenue unchanged (`₹0` added). |
| Partial payer on Monthly ₹1,500 (paid ₹1,000, owes ₹500) | `Neha Patil, 9822011223, , , 2026-10-05, Monthly, 2026-12-01, 2026-12-31, 1500, 1000, 500` | Active contract; `dues = ₹500` surfaced in Follow-ups & Collect Dues; MTD revenue unchanged. |
| Expired lapsed member (ended Nov, balance unknown) | `Rohan Joshi, 9765400112, , Old register, 2026-05-01, Monthly, 2026-10-15, 2026-11-14, , , ` | `memberships.status = 'expired'` (appears under `Expired`, NOT `Unassigned`); dues remain `NULL` (not fabricated as `0`). |

---

## 5. Attendance & High-Frequency Operational Performance (`PERF-01`, `WF-04`)

### 5.1 Observed End-to-End Trace per Single Check-In
1. **Initial Load (`app/app/[gymId]/attendance/page.tsx:22-97` + `GymLayout`):**
   - `getCachedGymAuthContext` (deduplicated via React `cache()`): **5–6 DB queries**.
   - Page `Promise.all` (**4 unbounded queries**): `members` (all statuses, no `.limit()`), `attendance` (today + selectedDate), `memberships` (**no `gym_id`, `branch_id`, `status`, or `.limit()`** — loads entire historical membership history for accessible branches!), and `profiles` (**unfiltered global `profiles` table read**). **Total = 9–10 queries.**
2. **Search & Render (`components/attendance/staff-checkin-client.tsx:156-258,617-718`):**
   - **No debounce** on `searchQuery` (`lines 555,782`); every keystroke filters and re-sorts the full in-memory member array and re-renders all matching DOM nodes without pagination or virtualization.
3. **Click "Check In" (`staffCheckInAction` in `lib/actions/attendance.ts:22-153`):**
   - Runs `getAuthorizedActionContext` (**5–6 DB queries**) + `members` check (omits `status = 'active'` check!) + `memberships` active check + `attendance` duplicate pre-check + `attendance.insert` (+ conditional select on `23505`). Total inside action = **9–10 DB queries**.
   - Pre-check (`lines 100-107`) returns `{ success: false, alreadyCheckedIn: true }` without `checkInId` (rendering an error banner in client), whereas race `23505` (`lines 129-134`) returns `{ success: true, alreadyCheckedIn: true, checkInId }` (inconsistent client handling).
4. **Post-Action Refresh (`staff-checkin-client.tsx:352-360`):**
   - Immediately calls `router.refresh()`, re-running `GymLayout` + `AttendancePage` (**9–10 more DB queries** and full-table RSC serialization).
   - **Operational Load:** Every single check-in executes **18–20 DB queries** (`~3,600–4,000 DB queries` across 200 morning/evening check-ins) plus full historical `memberships` & global `profiles` transfers.
5. **Grace Override Loss (`WF-04`):** `GraceOverrideDialog` (`attendance-dialogs.tsx:415`) passes `overrideReason` to `staffCheckInAction`, which validates it (`attendance.ts:14`) and **drops it** (`lines 112-118`); `attendance` lacks `is_override` / `override_reason`, so renewing a member later retroactively erases past override status.

### 5.2 Simplest High-Speed Check-In Architecture (No New Infrastructure)
- Replace Attendance SSR unbounded `memberships` + global `profiles` reads with a scoped active-members list (paginated/limit or lightweight `{ id, name, phone, status, active_plan_end_date, checked_in_today }`) + recent check-ins (`limit(50)` + pagination).
- Debounce search input (`150–200ms`) or query indexed prefix search for large gyms (`>500` members); limit visible DOM list (`slice(0, 50)` or pagination).
- Perform `staffCheckInAction` in **1 SQL RPC** (`record_attendance_checkin`: auth check + member active check + eligibility + atomic `INSERT ... ON CONFLICT DO NOTHING` + override flag/reason persistence) and update client state directly from the returned `{ id, checkInTime, isOverride }` **without calling `router.refresh()` on every tap**.

---

## 6. Backend Query & Mutation Performance Findings (`PERF-02`, `PERF-03`)

### 6.1 Auth & Layout Waterfalls
- `updateSession` (`middleware.ts:100`) uses `getClaims()` and injects `x-verified-user` (`0` Postgres queries).
- `getCachedGymAuthContext(gymId)` (`guard.ts:77-288`) is wrapped in React `cache()` with a primitive `string` key, so `GymLayout` and `page.tsx` **do share** those 5–6 queries within one page render (`getAuthorizedActionContext` outer wrapper misses cache due to object literal arg, `guard.ts:290`, but hits `getCachedGymAuthContext`).
- **Sequential Waterfalls Remaining:**
  - Server actions run in fresh POST requests and re-execute all 5–6 `guard.ts` queries (`guard.ts:88-183`) per click before running their own sequential queries (e.g., `quickEnrollMemberAction` adds 7 sequential queries after guard).
  - `expenses/page.tsx:17-39`, `expenses/all/page.tsx:17-39`, and `reports/page.tsx:38-70` await `params`/`searchParams`/`getCachedGymAuthContext`/`cookies()` sequentially instead of in `Promise.all`.
  - `expenses/page.tsx:59`, `expenses/all/page.tsx:59`, and `payments/page.tsx:85-89` re-query `gyms` despite `guard.ts` already loading `gyms`; `payments/page.tsx:112-121` adds a sequential owner `profiles` lookup; `guard.ts:174-183` adds a sequential `accounts` lookup for all non-owner staff.
  - `getCachedBranchContext` (`lib/auth/branch-context.ts:101`) is never called—every page calls uncached `resolveBranchContext`.

### 6.2 Page Query Scale Risks (Static Architectural Findings — Not Measured Benchmarks)

| Page | Queries / Load | Unbounded Queries (No `.limit()` / Date Filter) | Client Aggregation / Extra Load |
|---|---|---|---|
| **Dashboard** (`dashboard/page.tsx`) | 12–15 | `members`, `plans`, `attendance60DaysQuery` (fetches 60d when only 30d used), `memberships`, **all-time `payments`** (`:194-202`) | Node.js aggregation; unused `get_owner_dashboard_stats` SQL RPC (`20260912000001:33-125`) sits idle |
| **Members** (`members/page.tsx`) | 10–11 | All 5 page queries (`members`, `memberships`, **all-time `payments`**, `plans`, `invitations`) | Paginated in browser (`pageSize = 10`); fetches `payments` even for `trainer` |
| **Member Profile** (`[memberId]/page.tsx`) | 10–11 | `memberships`, `payments` (1 member) | `attendance` capped at `.limit(50)` (`:55`) silently truncates `totalWorkouts` & `currentMonthAttendance` KPIs (`:163,206`) |
| **Memberships** (`memberships/page.tsx`) | 9–10 | All 4 queries (`plans`, **all-time `payments`**, `members`, `memberships`) | Fetches all contracts & payments on SSR and joins/filters in JS |
| **Payments** (`payments/page.tsx`) | 10–12 | `members` (all active), **all-time `payments`** | Paginated in browser (`rowsPerPage = 10`); pulls all historical payments & joins |
| **Expenses** (`expenses/page.tsx`, `/all`) | 7–8 | **All-time `expenses`** | Browser-side period filtering, chart math & pagination (`expense-overview-client.tsx:120-198`) |
| **Reports** (`reports/page.tsx`) | 8–11 | `members`, `memberships` (no SQL `branch_id` filter!), **all-time `payments` & `expenses`** | `attendance` capped at `.limit(5000)` (`:100`); full analytics computed client-side (`unified-reports-client.tsx:300-670`) |

### 6.3 Repository Index Audit (`PERF-03`)
*(Note: Verified from repo SQL files `supabase_schema.sql`, `master_schema.sql`, and `migrations/*.sql`; deployed Postgres indexes remain unverified until staging metadata check.)*
- **Missing hot indexes in all repository SQL files:**
  1. `payments(membership_id)` (used by Dashboard, Members, Memberships, Follow-ups, `verifyPaymentAction`)
  2. `memberships(plan_id)` (used by `updatePlanAction` & `deletePlanAction` usage counts)
  3. `UNIQUE members(gym_id, phone)` (bulk import & enrollment duplicate protection relies on full `branches` join + `idx_members_phone`)
  4. `attendance(branch_id, check_in_time DESC)` (Dashboard recent check-in feed)
  5. Composite `(gym_id, branch_id, payment_date DESC)` on `payments`, `(gym_id, branch_id, expense_date DESC)` on `expenses`, `(gym_id, branch_id, status)` / `(member_id, start_date, end_date)` on `memberships`, `(branch_id, is_active)` on `membership_plans`, and `(gym_id, role, status)` on `invitations`.
- **Snapshot Drift & Duplicate Indexes:** `supabase_schema.sql` omits `payments_gym_idempotency_idx` (`20260912000001:307-311`) and `idx_expenses_category`/`idx_notices_active` (`20260922000003:113,117`), while carrying **12 duplicate single-column indexes** (e.g., `idx_attendance_member` + `idx_attendance_member_id`, `idx_payments_branch` + `idx_payments_branch_id`, `idx_invitations_token_hash` duplicating `UNIQUE`).

### 6.4 Proposed Operational Performance Targets *(Proposed Targets — Not Measured Results)*

| Workflow | Proposed Target (p95, Warm Runtime) | Key Architectural Enabler |
| :--- | :--- | :--- |
| **Attendance Check-In (Tap -> Confirmed UI)** | `< 250 ms` server RPC / `< 400 ms` UX | Single atomic RPC + local state update (eliminate 10-query action + `router.refresh()` waterfall) |
| **Member Search (1,000+ Member Gym)** | `< 150 ms` interactive response | `150ms` debounce + server/RPC prefix search or paginated slice (`<= 50` visible cards) |
| **Payment / Enrollment Mutation** | `< 400 ms` server RPC | Transactional RPC + `revalidatePath` (replacing 6 guard + 7 sequential round-trips) |
| **Core Page Initial Load (Dashboard/Reports/Ledger)** | `< 600 ms` SSR TTFB; `< 5` parallel DB queries | SQL-level date/page limits & summary RPCs (`get_owner_dashboard_stats` pattern) |
| **Bulk Import (500 Rows)** | `< 3 s` | Single transactional batch RPC with `UNIQUE (gym_id, phone)` instead of multi-chunk REST loops |

---

## 7. Missing or Conflicting Business Logic (`LOGIC-01`, `LOGIC-02`)

1. **Pending Dues & Discounts:** `payments.ts` reads/writes `memberships.pending_dues` (non-existent), Dashboard/Members/Profile/Follow-ups compute `plan.price - SUM(paid+partial)` dynamically on inconsistent contract scopes (`active` only vs `active+expired`), and `quickEnrollMemberAction` hides discounts inside text `notes` (`FIN-01`, `FIN-03`, `FIN-04`, `FIN-05`).
2. **Revenue vs. Refunds (`LOGIC-01`):** `UnifiedReportsClient` (`:156-166`) & `FinancialReportsClient` (`:146-156`) compute collections as `SUM(paid + partial) - SUM(refunded)`, whereas `dashboard/page.tsx:296-298` and `payments-ledger-client.tsx:278-284` ignore `refunded` rows completely.
3. **Four Conflicting Trial Rules (`LOGIC-01`, `CONT-03`):** `members/page.tsx:150-151` (`durationDays <= 14 || name.includes("trial")`) vs `memberships/page.tsx:213-214` (`price === 0 || name.includes("trial")`) vs `follow-ups/page.tsx:183` & `member-profile-client.tsx:151` (`name.includes("trial")`).
4. **Three Conflicting Expiry & IST Date Formulas (`LOGIC-01`):** `dashboard`/`follow-ups`/`attendance` use `+05:30` + `Math.round` vs `members/page.tsx:135` & `memberships/page.tsx:140` mixing server local `new Date()` with UTC `new Date(end_date)` + `Math.ceil` vs `members/[memberId]/page.tsx:99` using un-zoned `T00:00:00` + `Math.ceil`.
5. **Plan Versioning Splits Subscriber Counts (`LOGIC-01`):** `updatePlanAction` (`plans.ts:137-173`) deactivates the edited plan row (`is_active: false`) and inserts a **new** `plan_id`, leaving all existing subscribers attached to the deactivated plan row while the new active plan shows `0` subscribers (`memberships/page.tsx` queries).
6. **Active / Expired / Unassigned Definitions (`LOGIC-01`):** `memberships-client.tsx:297-299` filters Expired by DB `status === 'expired'`, whereas `members/page.tsx:146` and `unified-reports-client.tsx:369-396` treat `status === 'active' && endDate < today` as expired/no-valid-plan; `members/page.tsx:117` picks arbitrary unordered active row while Dashboard picks max `end_date`.
7. **Hardcoded `"paid"` on Partial Collections (`LOGIC-02`):** `RecordPaymentModal` (`:208`) sends `paymentStatus: "paid"` unconditionally, and `MemberProfileClient` (`:482`) opens `ReceiptModal` hardcoded as `"paid"` after renewal.

---

## 8. Consolidated Pass 2 Operational Issue Register

| ID | Pri | File Path & Lines | Workflow / Area | Behavior, Root Cause & Cross-Ref | Recommended Fix, Complexity & Acceptance Test |
|---|---|---|---|---|---|
| **`WF-01`** | **`P0`** | `lib/actions/onboarding.ts:50-182`; `supabase_schema.sql:169-178,448-458,1276-1288`; `lib/auth/redirect.ts:172` | Workspace Onboarding | Non-transactional `completeOnboardingAction` writes `accounts` then hits missing `gyms` `INSERT` RLS + missing `branches.phone`; fallback `create_owner_account` finds orphan `accounts` row and returns `gym_id: null` with no error -> permanent `/onboarding` <-> `/dashboard` loop. *(Verified source/schema)* | Route onboarding exclusively through hardened transactional `create_owner_account` RPC (accepting `branchName` + idempotent repair if orphan `accounts` row has 0 gyms); remove broken direct `gyms`/`branches.phone` writes. **Complexity:** Low. **Test:** Onboarding creates `account+gym+branch+gym_user` atomically and retries cleanly even if partial `accounts` row exists. |
| **`SYNC-01`** | **`P0`** | `app/app/[gymId]/payments/page.tsx:69`; `app/portal/[gymId]/payments/page.tsx:60,67`; `lib/actions/payments.ts:61-93,141-152,223,333-348` | Payments & Dues | Queries/updates `memberships.pending_dues` absent from all SQL schemas, causing PostgREST select failure on Payments Ledger or silent validation bypass (`DB-02`, `FIN-01`). *(Verified source/schema)* | Reconcile deployed schema and expose computed/maintained contract `pending_dues` + atomic payment RPC. **Complexity:** Medium. **Test:** `/payments` loads real ledger + dues on fresh migrated DB without PostgREST errors. |
| **`REL-01`** | **`P0`** | `lib/actions/members.ts:126-165,381-435`; `lib/actions/memberships.ts:98-150`; `lib/actions/payments.ts:145-151` | Enroll, Assign, Renew, Pay | Multi-step HTTP writes swallow `memberships`/`payments`/`invitations` insert/update errors and return `{ success: true }` + WA receipt (`CONT-02`, `F8`). *(Verified source)* | Replace multi-table mutations with atomic PostgreSQL RPCs and fail loudly on any error. **Complexity:** High. **Test:** Simulated payment failure rolls back membership & returns `{ success: false }`. |
| **`WF-02`** | **`P1`** | `lib/auth/guard.ts:108,110,306`; `app/app/[gymId]/branches/page.tsx:20,136-143`; `lib/actions/branches.ts:33,60-93`; `components/branches/branch-form-dialog.tsx:518-526` | Branch Management | `guard.ts` filters `.eq("is_active", true)` and drops `phone`/`is_main`; archived branches disappear and fail `targetBranchId` auth on restore; `updateBranchAction` writes non-existent `branches.phone` and lacks server archive dependency checks (`DB-03`). *(Verified source/schema)* | Fetch gym's full branch list (`is_active` both true/false) for branch management, bypass active-only block for authorized branch restore, reconcile `branches.phone` / `whatsapp_phone` / `is_main`, and enforce server archive checks. **Complexity:** Medium. **Test:** Owner archives non-main empty branch, sees it in `Archived`, restores it; active-member branch archive rejects server-side. |
| **`WF-03`** | **`P1`** | `lib/actions/members.ts:45-165,237-292`; `member-form-utils.ts:3-10` | Add / Edit Member | Full-pay enrollment runs 12–13 queries (redundant `gyms` select); `updateMemberAction` changes `members.branch_id` without syncing `members.gym_id` or child active `memberships.branch_id`. *(Verified source)* | Consolidate enrollment into atomic RPC; guard cross-branch transfer sync + `updateMemberSchema.notes` max length. **Complexity:** Medium. **Test:** Transferring member branch updates branch views consistently without orphan memberships. |
| **`WF-04`** | **`P1`** | `lib/actions/attendance.ts:14,48-53,100-134`; `components/attendance/attendance-dialogs.tsx:415`; `staff-checkin-client.tsx:339-386` | Attendance Check-In | `GraceOverrideDialog` discards `overrideReason`; renewing later erases historical override indicator; `staffCheckInAction` omits `member.status === 'active'`; pre-check duplicate returns `{ success: false }` without `checkInId` vs `23505` returning `{ success: true }`. *(Verified source/schema)* | Persist `is_override` & `override_reason` on `attendance`, enforce `status === 'active'`, and normalize conflict responses cleanly. **Complexity:** Medium. **Test:** Override check-in retains reason & badge even after member renews; suspended member rejected. |
| **`SYNC-02`** | **`P1`** | `quick-enroll-modal.tsx:828-886`; `edit-member-modal.tsx:591-665`; `member-form-utils.ts:3-10`; `lib/utils.ts:164-221` | Member Profiles | `gender`, `dob`, `address`, `whatsapp_phone`, `emergency_contact_*`, `joining_date` unpersisted; UI phone picker offers `+1/+44/+971/+65/+61` while `normalizeIndianPhone` rejects them. *(Verified source/schema)* | Add nullable member columns & schemas or restrict country options to supported normalization. **Complexity:** Low–Medium. **Test:** Optional fields persist across reloads & edits. |
| **`SYNC-03`** | **`P1`** | `follow-ups-client.tsx:169-200,439-580`; `plans-manager-client.tsx:35-109`; `lib/theme.ts:109`; `lib/actions/invitations.ts:93-102`; `staff/client.tsx:1020` | Follow-ups, Offers, Staff, Theme | Follow-up logs/outcomes, scripts (no `gymId` key), offers, and theme persist only in `localStorage`; `invitations.phone` dropped on insert; staff branch edit & invite resend missing. *(Verified source)* | Add `member_follow_ups`, `whatsapp_scripts`, `membership_offers`, persist `invitations.phone`, add `updateStaffBranchAccessAction` & token rotation resend. **Complexity:** Medium–High. **Test:** Data persists across devices/incognito sessions. |
| **`SYNC-04`** | **`P1`** | `next.config.ts:16-18`; `lib/actions/{payments,members,memberships,plans,branches,gym,invitations,notices,expenses,attendance}.ts`; `expense-overview-client.tsx:100`; `bulk-import-modal.tsx:720` | Cross-Page Cache Sync | 30s `staleTimes.dynamic` + zero `revalidatePath` calls in 8 action files (and missing `/reports`/`/dashboard` revalidation in `expenses.ts`/`attendance.ts`) leaves navigated pages stale; `ExpenseOverviewClient` ignores `initialSelectedBranchId`. *(Verified source)* | Add targeted `revalidatePath` calls in every mutation action + fix `ExpenseOverviewClient` initial branch state + refresh on Bulk Import dashboard exit. **Complexity:** Low. **Test:** Recording payment/expense/plan immediately updates Dashboard & Reports on navigation. |
| **`MIG-01`** | **`P1`** | `components/members/bulk-import-modal.tsx`; `lib/actions/members.ts:468-867`; `supabase_schema.sql:543-642` | Quick Data Migration | Supports 4-column CSV only; lacks `joining_date`, plan contracts, `agreed_fee`, `opening_paid`, `balance_due`, `is_historical` flag, and `UNIQUE (gym_id, phone)`. *(Verified source/schema)* | Implement contract-aware 11-column standardized CSV import RPC with `is_historical` revenue separation (`FIN-06`). **Complexity:** High. **Test:** Migrating active/expired contracts & opening balances leaves current-month revenue unchanged. |
| **`MIG-02`** | **`P1`** | `lib/actions/members.ts:488,818-845`; `lib/utils.ts:240-306` | Bulk Import Reliability | `errors[]` declared but never returned; chunk failures abort silently without unattempted count; `parseCsv` does not strip `\uFEFF` BOM natively; raceable pre-insert duplicate check without DB unique index. *(Verified source)* | Strip `\uFEFF` in `parseCsv`, run single transactional batch RPC keyed by `import_batch_idempotency_key`, populate per-row outcomes (`errors[]`). **Complexity:** Medium. **Test:** BOM CSV, partial errors, and concurrent duplicate runs behave deterministically. |
| **`PERF-01`** | **`P1`** | `app/app/[gymId]/attendance/page.tsx:56-97`; `staff-checkin-client.tsx:241-258,352-360`; `lib/actions/attendance.ts:22-153` | Attendance Scale | 18–20 DB queries per check-in (action + `router.refresh()`), unbounded historical `memberships` & global `profiles` load, un-debounced full-array client sort/render. *(Static architectural trace)* | Single RPC check-in + incremental client update + debounced/bounded member lookup (`<=50` rendered). **Complexity:** Medium. **Test:** Check-in executes <= 2 queries without `router.refresh()` full reload. |
| **`PERF-02`** | **`P1`** | `dashboard`, `members`, `[memberId]`, `memberships`, `payments`, `expenses`, `reports/page.tsx`; `guard.ts:88-183`; `expenses.ts`/`reports/page.tsx` sequential awaits | Backend Query Efficiency | All-time unbounded `SELECT`s across ledgers; client-side analytics; `.limit(5000)` truncating Reports; `.limit(50)` truncating Member Profile `totalWorkouts`; duplicate `gyms` queries & sequential `Promise` awaits; unused `get_owner_dashboard_stats` RPC. *(Static trace + source bugs)* | Server-side SQL aggregation RPCs & pagination, separate member `attendance` `count` query on Profile, parallelize header/guard awaits, deduplicate `gyms`. **Complexity:** High. **Test:** Profile `totalWorkouts` matches full DB count; Reports handles >5,000 rows without truncation. |
| **`LOGIC-01`** | **`P1`** | `dashboard`, `members`, `[memberId]`, `memberships`, `follow-ups`, `reports`, `lib/actions/plans.ts:137-173` | Cross-Module Logic | Conflicting dues (`pending_dues` vs `plan.price - paid`), refunds (`Reports` subtracts, `Dashboard`/`Payments` ignore), 4 trial definitions, 3 IST/UTC date formulas, and plan versioning splitting subscriber counts (`CONT-03`, `FIN-05`). *(Verified source)* | Extract single shared server-side status/IST/balance helpers (`computeMembershipStatus`, `getTodayIST`), handle refunds uniformly, aggregate subscriber counts by plan lineage or `agreed_fee` snapshots. **Complexity:** Medium. **Test:** Identical figures for a member across Dashboard, Members, Profile, Follow-ups, and Reports. |
| **`PERF-03`** | **`P2`** | `supabase_schema.sql`, `master_schema.sql`, `migrations/*.sql` | Repo DB Indexes | Missing repo indexes on `payments(membership_id)`, `memberships(plan_id)`, `UNIQUE members(gym_id, phone)`, `attendance(branch_id, check_in_time DESC)`, composite date indexes; 12 duplicate indexes in `supabase_schema.sql`. *(Verified repo SQL; live DB pending)* | Audit `pg_indexes` on deployed DB and add missing composite/FK indexes while dropping duplicates. **Complexity:** Low. **Test:** `EXPLAIN ANALYZE` uses index scans on hot filters. |
| **`WF-05`** | **`P2`** | `lib/actions/onboarding.ts:13,22,137`; `lib/auth/guard.ts:227-237` | Onboarding Edge Cases | `pilotCode` discarded; signup (`starter` 14d) vs onboarding (`pro` 60d) mismatch; non-UUID `"default-${gymId}"` synthetic branch fallback breaks UUID Zod validation. *(Verified source)* | Validate or remove `pilotCode` input; unify initial trial terms; ensure branch creation is strictly DB-atomic. **Complexity:** Low. **Test:** Zero synthetic non-UUID branch IDs possible. |
| **`SYNC-05`** | **`P2`** | `lib/actions/gym.ts:13-42`; `settings-view-client.tsx`; `lib/auth/guard.ts:93` | Gym Settings | `gyms.email`/`address` omitted from `guard`/`updateGymProfileAction`; `logo_url`/UPI/receipt footer/notification toggles deferred. *(Verified source/schema)* | Persist `gyms.{email, address}` + `gym_settings` table & storage policy (`GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` §8.5). **Complexity:** Medium. **Test:** Settings edits persist across browsers. |
| **`LOGIC-02`** | **`P2`** | `components/payments/record-payment-modal.tsx:208`; `components/members/member-profile-client.tsx:482` | Payment Status UX | `RecordPaymentModal` hardcodes `paymentStatus: "paid"` even for partial dues; Profile renewal opens Receipt modal hardcoded `"paid"`. *(Verified source)* | Compute `paid` vs `partial` server-side from remaining contract balance (`FIN-06`). **Complexity:** Low. **Test:** Partial collection saves as `payment_status = 'partial'`. |
| **`TEST-01`** | **`P2`** | `tests/unit/setup-onboarding-modal.test.ts`; `tests/unit/payment-idempotency.test.ts`; pre-sprint ESLint files | Verification Gaps | 3/5 failing SSR `createPortal` assertions; `payment-idempotency.test.ts` tests an in-memory mock instead of `recordPaymentAction`; 25 pre-existing ESLint errors; 0 tests for onboarding rollback, cross-page revalidation, or >5k row queries. *(Verified run output)* | Fix SSR test harness + ESLint debt; add Vitest/Playwright/isolated DB tests for onboarding, revalidation, BOM CSV, and concurrency. **Complexity:** Medium. **Test:** Clean `npm test`, `npm run lint`, and isolated DB suite. |

---

## 9. Cross-References to Pass 1 (`GYMAPRA_SECURITY_FINANCE_AUDIT.md`)

- **`SEC-01`** (`profiles` global RLS + `attendance/page.tsx:86-89`) <-> **`PERF-01`** (unfiltered `profiles` full-table fetch on every Attendance load & `router.refresh()`).
- **`SEC-03`** (fail-open `guard.ts:251-256`) <-> **`WF-02`** (`guard.ts:108-110` active-only branch filter + `branches/page.tsx` restore deadlock).
- **`FIN-01` / `DB-02`** (missing `memberships.pending_dues` & `dues === 0` bypass) <-> **`SYNC-01`** (PostgREST failure on `payments/page.tsx:69` & `portal/payments/page.tsx:60,67`).
- **`FIN-03` / `FIN-04`** (notes-only discounts, live `plan.price` dues) <-> **`LOGIC-01`** (`updatePlanAction` versioning subscriber split + cross-module dues drift).
- **`FIN-06`** (`is_historical` missing, `paymentStatus: "paid"` hardcoded) <-> **`MIG-01`** (assisted Excel->CSV migration opening balances) & **`LOGIC-02`**.
- **`CONT-02`** (non-atomic enroll/assign/renew) <-> **`REL-01`** (swallowed DB errors returning `{ success: true }` + WA receipt).
- **`DB-03`** (`branches.phone` mismatch) <-> **`WF-01`** (onboarding branch failure) & **`WF-02`** (branch editing).

---

## 10. Combined Dependency-Based Implementation Roadmap (Pass 1 + Pass 2)

### Group A — Database Schema Reconciliation, Security & Onboarding Foundation
- **Included IDs:** `DB-01`–`DB-03`, `SEC-01`–`SEC-07`, `WF-01`, `WF-05`, `PERF-03`
- **Changes:** Inspect live deployed Supabase metadata vs `supabase_schema.sql`/`master_schema.sql`; ship reconciled migration adding `agreed_fee`, `discount_amount`, `net_payable`, `pending_dues` (computed/maintained), `payments.idempotency_key` (`UNIQUE`), `branches.{phone, whatsapp_phone, is_main}`, `UNIQUE members(gym_id, phone)`, `attendance.{is_override, override_reason}`, and missing indexes; lock `profiles`, `payments`, `invitations`, `members_own_update`, `attendance_member_insert_own` RLS; fix `guard.ts` fail-closed branch logic; enforce page/action capability & `gym_id` checks; unify `completeOnboardingAction` on hardened `create_owner_account` RPC.
- **Owner Decisions Required:** Front-desk `staff` financial visibility; email vs phone-OTP member invite binding; undo check-in & verification role rules.
- **Dependencies:** Must execute **first** (deployed schema truth & RLS block all downstream financial/migration work).
- **Acceptance Criteria & Tests:** Zero cross-tenant `profiles`/`payments` leaks; onboarding succeeds cleanly and recovers from partial `accounts`; `tsc`, lint, and isolated RLS integration suite pass.

### Group B — Members, Membership Contracts & Lifecycle Atomicity
- **Included IDs:** `CONT-01`–`CONT-05`, `WF-03`, `SYNC-02`
- **Changes:** Add optional member columns (`joining_date`, `gender`, `date_of_birth`, `address`, `whatsapp_phone`, `emergency_contact_*`) or align country picker; fix `ManageMembershipModal` / `manageMembershipAction` double-freeze bug and invalid terminal-state transitions; implement atomic `enroll_member_atomic`, `assign_membership_atomic`, `renew_membership_atomic` RPCs; keep `updatePlanAction` versioning atomic with `agreed_fee` snapshots so subscriber counts stay consistent; enforce branch-transfer sync on `updateMemberAction`.
- **Owner Decisions Required:** Freeze limits/permissions; Trial definition; whether `updateMemberAction` transfers historical contracts or future-only.
- **Dependencies:** Group A schema columns & `planId` tenant checks.
- **Acceptance Criteria & Tests:** Mid-flight payment failure rolls back membership; freeze adds exact selected days once; plan price edit preserves old contract fees without losing subscriber visibility.

### Group C — Payments, Discounts, Expenses & Cross-Page Sync
- **Included IDs:** `FIN-01`–`FIN-06`, `SYNC-01`, `REL-01`, `LOGIC-02`, `SYNC-04`
- **Changes:** Implement atomic `record_verified_payment` & `verify_pending_payment` RPCs with `FOR UPDATE` locking, `idempotency_key`, `outstanding <= 0` / `amount > outstanding` rejection, and server-derived `paid` vs `partial` status; fix `validatePaymentAmountAgainstDues` (`dues <= 0`); attach client UUID `idempotencyKey` in modals; add `revalidatePath` across all Server Actions & fix `ExpenseOverviewClient` initial branch state.
- **Owner Decisions Required:** Renewal unpaid prior balance policy; refund/reversal ledger model.
- **Dependencies:** Groups A & B (`net_payable`, `idempotency_key` unique index).
- **Acceptance Criteria & Tests:** Concurrent `₹500` twin requests on `₹500` dues collect `₹500` total; overpayments & `dues === 0` payments reject; `Expenses`/`Payments`/`Members` mutations immediately update `/dashboard` & `/reports`.

### Group D — Quick Data Migration (Assisted Excel -> Standardized CSV)
- **Included IDs:** `MIG-01`, `MIG-02`, `FIN-06`
- **Changes:** Fix `parseCsv` native `\uFEFF` BOM stripping; keep strict CSV format (team assists gym Excel -> CSV export using the 11-column standardized template); create single transactional `bulk_migrate_members_atomic` RPC keyed by `import_batch_idempotency_key` inserting `members` + active/expired `memberships` + `is_historical` opening settlement metadata + populated per-row `errors[]`; call `router.refresh()` + `revalidatePath` on completion.
- **Owner Decisions Required:** Minimum required migration columns for Pune onboarding; policy on unknown historical balances (`NULL` vs prompt staff review).
- **Dependencies:** Groups A, B, C (`agreed_fee`, `is_historical`, `UNIQUE (gym_id, phone)`).
- **Acceptance Criteria & Tests:** 500-row BOM CSV with active/expired/partial/unknown balances imports idempotently with accurate row-level errors and zero inflation of current-month revenue.

### Group E — Attendance, Follow-ups & Daily Operations
- **Included IDs:** `PERF-01`, `WF-04`, `SYNC-03` (Follow-ups/Offers/Scripts)
- **Changes:** Replace Attendance check-in + 10-query `router.refresh()` waterfall with single atomic check-in RPC (`record_attendance_checkin`) storing `is_override`/`override_reason` + local incremental state update + debounced bounded search; add `member_follow_ups`, `whatsapp_scripts` (`gym_id`-scoped), and `membership_offers` tables/actions replacing `localStorage` persistence; add real `last_check_in_date` inactivity query with 7-day new-member grace period.
- **Dependencies:** Group A & B.
- **Acceptance Criteria & Tests:** Check-in completes in `<= 2` DB queries; override reason survives future renewals; scripts/logs/offers persist across devices.

### Group F — Staff, Branches & Settings
- **Included IDs:** `WF-02`, `SYNC-03` (Staff/Theme), `SYNC-05`
- **Changes:** Load inactive branches cleanly for `BranchesPage` and allow authorized restore in `updateBranchAction`; add server checks preventing archiving `is_main` or occupied branches; persist `invitations.phone`; add `updateStaffBranchAccessAction` & token-rotating invite resend; expose `gyms.{email, address}` and add `gym_settings` / `user_preferences` (logo, receipt footer, UPI/bank text, theme preference).
- **Dependencies:** Group A (`branches` columns, `invitations` RLS).
- **Acceptance Criteria & Tests:** Archive -> visible in Archived -> Restore succeeds; branch phone & staff assignments persist across devices.

### Group G — Dashboard, Reports & Shared Business Logic
- **Included IDs:** `LOGIC-01`, `PERF-02` (Aggregation/Accuracy)
- **Changes:** Consolidate trial classification, IST date math (`getTodayIST`), refund handling, and dues aggregation into shared server/SQL functions; create SQL reporting/dashboard aggregation RPCs (reviving `get_owner_dashboard_stats` pattern) eliminating 5,000-row Reports truncation, 50-row Member Profile workout truncation, and client-side ledger loops.
- **Dependencies:** Groups A, B, C, E.
- **Acceptance Criteria & Tests:** Dashboard, Members, Profile, Follow-ups, Payments, and Reports reconcile 100% on revenue, refunds, active/expired counts, and dues for gyms with `>10,000` check-ins and `>5,000` payments.

### Group H — Performance Hardening & Automated Regression Suite
- **Included IDs:** `PERF-02` (Waterfalls/Duplicates), `PERF-03`, `TEST-01`
- **Changes:** Remove redundant `gyms` queries in `expenses`/`payments`, parallelize sequential RSC awaits, fix `setup-onboarding-modal.test.ts` SSR portal assertions, eliminate 25 pre-existing ESLint errors, and build full isolated-DB security/concurrency/migration/E2E regression tests.
- **Dependencies:** Groups A–G.

---

## 11. Business Decisions Requiring Owner Approval

*(Consolidated with Pass 1 Section 9 decisions)*
1. **Excel vs. Assisted Standardized CSV for Onboarding (`MIG-01`):** Approve assisted Excel-to-11-column-CSV conversion by GymApra team for initial Pune gyms vs. building native `.xlsx` server upload immediately.
2. **Non-Indian Phone Numbers (`SYNC-02`):** Keep Indian-only phone normalization (`/^[6-9]\d{9}$/`) and remove `+1/+44/+971/+65/+61` options from UI, or support E.164 international mobile numbers.
3. **Grace Override Authorization & Audit Trail (`WF-04`):** Confirm whether `override` attendance is `owner`/`manager` only and require mandatory or optional `overrideReason` storage.
4. **Trial Classification & Expiry/Dues Consistency (`LOGIC-01`):** Pick one authoritative Trial rule (`is_trial` flag vs `price === 0` vs `duration <= 14` vs name) and decide whether Dashboard `Pending dues` includes unpaid expired contracts alongside active contracts.
5. **Cross-Device Persistence Scope (`SYNC-03`, `SYNC-05`):** Confirm launch priority between `member_follow_ups` + `whatsapp_scripts` + `membership_offers` DB persistence vs keeping theme preference browser-local.
6. **Branch Transfer Behavior (`WF-03`):** When editing a member's branch, confirm whether active memberships should auto-transfer to the new branch or stay on the issuing branch.

---

## 12. Required Verification Tests

1. **Onboarding Recovery & Atomicity:** Partial failure on `/onboarding` does not orphan `accounts` or trap user in redirect loop; fresh gym creates `account + gym + branch + gym_user` atomically.
2. **Cross-Route Cache Invalidation:** Recording payment, expense, plan edit, branch edit, or bulk import immediately reflects updated metrics on `/dashboard` and `/reports` without manual browser hard-reload.
3. **Attendance Peak-Load & Override:** Check-in runs without full-page `router.refresh()` waterfall; `overrideReason` persists and survives subsequent membership renewal; `status !== 'active'` member is rejected; duplicate tap handles race uniformly.
4. **Migration & CSV Edge Cases:** UTF-8 BOM CSV round-tripped from `downloadCSV` imports cleanly; 500-row active/expired/partial/unknown batch runs atomically; `errors[]` reports exact failed rows; `is_historical` collections do not inflate MTD revenue.
5. **Branch Archive/Restore & Cross-Device Sync:** Archiving an empty branch moves it to `Archived` and restoring succeeds; member optional fields, follow-up logs, scripts, and offers persist across incognito login.
6. **Baseline Fix Targets:** Repair `tests/unit/setup-onboarding-modal.test.ts` (3 SSR `createPortal` failures), replace `tests/unit/payment-idempotency.test.ts` in-memory mock with real `recordPaymentAction` tests, and clear 25 untouched ESLint errors.

---

## 13. Coverage Tracker & Deployed Database Verification Requirements

- **Directly & Subagent-Inspected Areas:** All routes and layouts under `app/app/[gymId]/*`, `app/portal/[gymId]/*`, `app/onboarding/*`, `app/signup/*`, `app/login/*`, `app/select-workspace/*`, `app/invite/*`, `app/auth/callback/route.ts`, `proxy.ts`, `next.config.ts`, `package.json`, all files in `lib/auth/*`, `lib/actions/*`, `lib/supabase/*`, `lib/validations/*`, `lib/utils*`, `lib/reports/report-utils.ts`, core client modals/views (`quick-enroll`, `edit-member`, `renew-membership`, `bulk-import`, `assign-membership`, `manage-membership`, `record-payment`, `pay-dues`, `staff-checkin`, `attendance-dialogs`, `follow-ups-client`, `plans-manager-client`, `offer-form-modal`, `branch-manager-client`, `branch-form-dialog`, `settings-view-client`, `staff/client.tsx`, `expense-overview-client`, `unified-reports-client`), plus `supabase_schema.sql`, `master_schema.sql`, and all 8 `migrations/*.sql`.
- **Deployed Database Verification Pending (Cannot Execute Without Isolated Staging/Read-Only Metadata Access):**
  1. Actual deployed PostgreSQL column definitions (`memberships.pending_dues`, `branches.phone`, `payments.idempotency_key`, `memberships.status` & `payments.payment_status` `CHECK` constraints).
  2. Live RLS policy expressions & `SECURITY DEFINER` function grants (`pg_policies`, `pg_proc`) vs `supabase_schema.sql` / `20261015000001`.
  3. Live indexes (`pg_indexes`) and `EXPLAIN ANALYZE` query plans under realistic multi-thousand row gym cardinality, plus whether `get_owner_dashboard_stats` exists identically in live DB.
