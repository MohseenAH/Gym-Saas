# GymApra V2 — Deferred Backend Requirements Register

**Updated through:** Run 5A (Bulk Import V2 & Assisted Gym Onboarding)  
**Branch:** `ui/prelaunch-refinement`  
**Constraint:** UI sprint only; no Supabase schema, migration, RLS, RPC, or server-side business-logic modifications were made.

---

## 1. Member Profile & Registration Field Gaps (`public.members`)

### 1.1 Unpersisted Demographic, Contact, and Emergency Fields
- **Where observed:** [`supabase/migrations/20260922000001_v2_identity_schema.sql`](supabase/migrations/20260922000001_v2_identity_schema.sql), [`lib/actions/members.ts`](lib/actions/members.ts) (`quickEnrollMemberSchema`, `quickEnrollMemberAction`, `updateMemberSchema`, `updateMemberAction`), [`components/members/quick-enroll-modal.tsx`](components/members/quick-enroll-modal.tsx), [`components/members/edit-member-modal.tsx`](components/members/edit-member-modal.tsx)
- **Current behavior:**
  - `public.members` persists `full_name`, `phone`, `email`, `status` (`active | inactive | suspended`), `notes`, `avatar_url`, `branch_id`, `gym_id`, and `user_id`.
  - Prototype fields **Gender** (`Male | Female | Other`), **Date of Birth** / **Age**, **Address**, **Separate WhatsApp Number** (`whatsapp_phone`), **Emergency Contact Name**, and **Emergency Contact Phone** do not exist in `public.members` or Zod action schemas.
  - Both Add Member and Edit Member keep `Gender`, `Date of Birth`, and `Emergency Contact` visibly marked `"DB sync pending"` (disabled) and warn when a distinct WhatsApp number is entered, preventing silent data loss.
- **Proposed backend correction & acceptance tests:**
  - Add nullable columns to `public.members`: `gender TEXT CHECK (gender IN ('male', 'female', 'other'))`, `date_of_birth DATE`, `address TEXT`, `whatsapp_phone TEXT`, `emergency_contact_name TEXT`, `emergency_contact_phone TEXT`.
  - Extend `quickEnrollMemberSchema`, `updateMemberSchema`, and `members` queries (`members/page.tsx`, `members/[memberId]/page.tsx`) to validate, normalize, store, and prefill these fields.
  - Acceptance test: creating and editing a member with optional gender/DOB/WhatsApp/emergency fields persists across reloads and preserves unchanged values when updating other fields.

### 1.2 Notes Field Length & Medical Context Separation
- **Where observed:** [`lib/actions/members.ts`](lib/actions/members.ts) (`quickEnrollMemberSchema` caps `notes` at 500 chars; `updateMemberSchema` has no explicit `.max(500)`).
- **Proposed backend correction:** Align `updateMemberSchema.notes` validation and consider separating structured `medical_notes` from general staff `notes` if needed.

---

## 2. Membership Pricing, Discount & Outstanding Balance Inconsistencies

### 2.1 Discount Loss Between `quickEnrollMemberAction` and `members/page.tsx` Balance Calculation
- **Where observed:** [`lib/actions/members.ts`](lib/actions/members.ts) (`quickEnrollMemberAction` lines 104–147), [`app/app/[gymId]/members/page.tsx`](app/app/[gymId]/members/page.tsx) (lines 164–166), [`app/app/[gymId]/members/[memberId]/page.tsx`](app/app/[gymId]/members/[memberId]/page.tsx) (lines 139–144), [`supabase/migrations/20260922000003_v2_operational_schema.sql`](supabase/migrations/20260922000003_v2_operational_schema.sql)
- **Current behavior:**
  - `public.memberships` only stores `member_id`, `plan_id`, `start_date`, `end_date`, `status`, and `notes`. It has **no** persisted `plan_price`, `discount_amount`, `final_price`, or `pending_dues` column on the contract row (note `recordPaymentAction` queries `memberships.pending_dues`, which depends on schema/views outside base migration `20260922000003`).
  - When `quickEnrollMemberAction` enrolls a member with `discount > 0`, it subtracts `discount` when calculating `pendingDues = Math.max(0, planPrice - discount - amountPaid)` and marks payment `paid` if `amountPaid >= planPrice - discount`, recording the discount **only as text inside `notes`**.
  - However, `app/app/[gymId]/members/page.tsx` and `app/app/[gymId]/members/[memberId]/page.tsx` compute `outstandingDues = planPrice - totalPaid` directly from `membership_plans.price` minus confirmed `payments.amount` — ignoring any enrollment discount! As a result, a discounted full-cash enrollment still displays the discount amount as `"Pending fees"`.
- **Proposed backend correction & acceptance tests:**
  - Persist `plan_price_snapshot`, `discount_amount`, and `net_payable` on `public.memberships` at enrollment/assignment time (also decoupling historical dues from future plan price edits!).
  - Update Members directory, Member profile, and Follow-ups dues aggregation to use `net_payable - confirmed_paid`.
  - Acceptance test: enrolling a member on a ₹3,000 plan with ₹500 discount and ₹2,500 paid yields `Pending fees = ₹0` across Members, Member Profile, Payments, and Follow-ups.

### 2.2 Offer Selection & Payment Reference on Initial Enrollment
- **Where observed:** [`lib/actions/members.ts`](lib/actions/members.ts) (`quickEnrollMemberSchema`, `payments.insert`), [`lib/actions/payments.ts`](lib/actions/payments.ts) (`recordPaymentSchema`), [`lib/validations/offers.ts`](lib/validations/offers.ts)
- **Current behavior:**
  - `quickEnrollMemberAction` accepts a raw numeric `discount` without applying validated gym `offers` / promo rules.
  - `quickEnrollMemberAction` does not accept a `paymentReference` / `paymentNotes` parameter (payment notes are hardcoded to `"Enrollment fee for ..."`).
- **Proposed backend correction & acceptance tests:**
  - Support optional `offerId` validation and optional `paymentReference` (e.g. UTR / receipt ref) on `quickEnrollMemberSchema`, persisting `reference` on `public.payments`.
  - Acceptance test: entering a UTR reference during Step 3 saves with the payment ledger row and appears in Payment receipts.

---

## 3. Member Directory Queries, Attendance & Status Consistency

### 3.1 Missing `lastVisit` Attendance Aggregation on Members Directory
- **Where observed:** [`app/app/[gymId]/members/page.tsx`](app/app/[gymId]/members/page.tsx), [`app/app/[gymId]/members/[memberId]/page.tsx`](app/app/[gymId]/members/[memberId]/page.tsx), [`components/ui/expandable-member-card.tsx`](components/ui/expandable-member-card.tsx)
- **Current behavior:**
  - `app/app/[gymId]/members/page.tsx` does not query `attendance`, so `lastVisit` is omitted cleanly on `ExpandableMemberCard`.
- **Proposed backend correction & acceptance tests:**
  - Add a scoped `last_check_in_date` lookup/RPC per member in `members/page.tsx` (in IST) without N+1 queries.
  - Acceptance test: member directory cards display `"Today"`, `"Yesterday"`, formatted date, or explicit `"Never"` without extra per-card queries.

### 3.2 Expired vs. Unassigned & Historical Dues Gap
- **Where observed:** [`app/app/[gymId]/members/page.tsx`](app/app/[gymId]/members/page.tsx) (line 47–50 `.eq("status", "active")`), [`lib/actions/members.ts`](lib/actions/members.ts) (`renewMembershipAction` lines 380–387 setting prior status `'renewed'` / `'completed'`), [`lib/utils/membership-status.ts`](lib/utils/membership-status.ts)
- **Current behavior:**
  - Filtering `memberships` by `.eq("status", "active")` causes any member whose contract already moved to `status = 'expired'` to lose their `activePlan` summary and appear as `Unassigned`, and hides unpaid dues on non-active contracts.
  - Additionally, `app/app/[gymId]/members/page.tsx` compares dates with `new Date()` server clock instead of strictly normalizing via `getTodayIST()`, whereas `computeMembershipStatus` in `lib/utils/membership-status.ts` computes IST-consistent day boundaries.
- **Proposed backend correction & acceptance tests:**
  - Query the latest non-cancelled membership summary per member (excluding `'renewed'` superseded contracts when a newer `'active'` contract exists), standardize IST date math via `getTodayIST()`, and compute total `pendingBalance` across unpaid contracts (`null` when no contract exists).
  - Acceptance test: an expired member (`status = 'expired'`) renders with `Expired` badge, previous plan name, expiry date, and any unpaid balance.

---

## 4. Bulk Import V2 & Assisted Onboarding Backend Requirements

### 4.1 Excel (`.xlsx`) Parser Selection & Security Review
- **Current limitation:** [`components/members/bulk-import-modal.tsx`](components/members/bulk-import-modal.tsx) restricts uploads strictly to UTF-8 `.csv` files parsed by [`parseCsv`](lib/utils.ts).
- **Relevant files:** [`components/members/bulk-import-modal.tsx`](components/members/bulk-import-modal.tsx), [`lib/utils.ts`](lib/utils.ts), `package.json`.
- **Proposed solution:** Evaluate and approve a hardened Excel parser (`exceljs` or sandboxed strict XML reader) enforcing workbook sheet count (`Members` only), formula injection rejection, external link/macro rejection, zip-bomb decompression byte caps, and max 500 rows before enabling `.xlsx` upload & template downloads.
- **Acceptance test:** Malicious `.xlsx` payloads (XXE, zip bomb, formulas, extra sheets, >500 rows) are rejected cleanly without crashing the server or client; valid 11-column workbooks parse identically to CSV.

### 4.2 Provisional 11-Column Expanded Migration Template
- **Current limitation:** [`previewBulkImportMembersAction`](lib/actions/members.ts) and [`bulkImportMembersAction`](lib/actions/members.ts) accept only 4 columns (`Full Name`, `Phone`, `Email`, `Notes`).
- **Provisional expanded schema (awaiting backend approval):** `Full Name`, `Phone`, `Email`, `Notes`, `Joining Date`, `Membership Plan`, `Start Date`, `Expiry Date`, `Agreed Fee`, `Amount Paid`, `Balance Due`.
- **Relevant files:** [`lib/actions/members.ts`](lib/actions/members.ts), [`components/members/bulk-import-modal.tsx`](components/members/bulk-import-modal.tsx).
- **Proposed solution:** Extend Zod validation schemas and preview RPC to validate optional joining dates, exact plan names, contract dates, and opening financial arithmetic (`Agreed Fee - Amount Paid = Balance Due`).
- **Acceptance test:** Live templates expose all 11 columns once the backend contract ships, and unknown optional fields remain blank rather than defaulted to `0`.

### 4.3 Missing Member Demographic & Lifecycle Schema Columns
- **Current limitation:** `public.members` lacks `joining_date`, `gender`, `date_of_birth`, `whatsapp_phone`, and `emergency_contact_*` (see Section 1.1).
- **Relevant files:** [`supabase/migrations/20260922000001_v2_identity_schema.sql`](supabase/migrations/20260922000001_v2_identity_schema.sql), [`lib/actions/members.ts`](lib/actions/members.ts).
- **Proposed solution:** Add nullable `joining_date DATE` alongside optional demographic columns and populate during migration without fabricating join dates from import timestamps.
- **Acceptance test:** Historical members retain their original `joining_date` across Members list and Member profile views.

### 4.4 Historical Membership History & Accurate Active/Expired Classification
- **Current limitation:** Imported members currently receive no `public.memberships` contract rows and appear as `Unassigned` (`status = 'active'` on `public.members`, no plan). Also past contracts with `end_date < todayIST` are not systematically transitioned to `'expired'`.
- **Relevant files:** [`supabase/migrations/20260922000003_v2_operational_schema.sql`](supabase/migrations/20260922000003_v2_operational_schema.sql), [`lib/actions/members.ts`](lib/actions/members.ts), [`lib/utils/membership-status.ts`](lib/utils/membership-status.ts).
- **Proposed solution:** Resolve plan by authorized branch/gym, insert `memberships` contracts with `status = 'expired'` when `expiry_date < todayIST` or `'active'` when `expiry_date >= todayIST`.
- **Acceptance test:** Imported expired contracts appear under `Expired` rather than `Unassigned`, and active contracts inside 7 days appear under `Expiring soon`.

### 4.5 Historical Payment Handling, Agreed Fees, Discount Persistence & Opening Balances
- **Current limitation:** `public.memberships` has no `plan_price_snapshot`, `discount_amount`, or `agreed_fee`/`net_payable` columns, and `public.payments` has no `is_historical_opening_balance` flag.
- **Financial & UX impact:** Recording historical `Amount Paid` into standard `payments` would falsely inflate current-month revenue on Dashboard & Reports; converting unknown `Balance Due` into `0` would silently erase unverified balances.
- **Proposed solution:** Store historical paid totals as non-revenue opening settlement metadata (`is_opening_migration = true` or dedicated migration ledger) excluded from live monthly collection metrics, and persist nullable `agreed_fee`, `opening_paid`, and `opening_balance_due` (leaving unknown dues as `NULL`, never `0`).
- **Acceptance test:** Importing a member with `Agreed Fee = 3000, Amount Paid = 2000, Balance Due = 1000` shows `₹1,000` pending due in Follow-ups without increasing Dashboard/Reports "This month collections" by `₹2,000`.

### 4.6 Transactional Batch Writes, DB Duplicate Enforcement & Idempotent Retries
- **Current limitation:** `bulkImportMembersAction` performs application-level phone existence queries followed by chunks of 100 inserts, catching `23505` unique violations per-row without idempotency batch keys or cross-table transaction atomicity (for future member + membership + opening balance writes).
- **Relevant files:** [`lib/actions/members.ts`](lib/actions/members.ts) (lines 779–845), [`supabase/migrations/20260922000001_v2_identity_schema.sql`](supabase/migrations/20260922000001_v2_identity_schema.sql).
- **Security & reliability limitation:** Concurrent UI tabs or overlapping imports could race between the pre-insert `SELECT` and chunk `INSERT`; frontend duplicate suppression (`executeInFlightRef`) does not replace DB uniqueness + idempotent transaction RPCs.
- **Proposed solution:** Wrap multi-table member migration in a PostgreSQL transactional RPC (`SECURITY INVOKER` + RLS check) keyed by client `import_batch_idempotency_key`, relying on DB unique constraints `(gym_id, phone)` / `(branch_id, phone)` per tenancy rule.
- **Acceptance test:** Submitting the exact batch twice concurrently creates each member once with identical final summary and zero partial orphan rows.

### 4.7 Row-Level Execution Results, Progress Reporting & Import Audit History
- **Current limitation:** `BulkImportExecutionResult` (`lib/actions/members.ts:483`) declares `errors?: Array<{ row: number; phone: string; error: string }>`, but `bulkImportMembersAction` currently leaves `errors` unpopulated and returns aggregate `importedCount`, `skippedCount`, and `failedCount` only after completion (no streaming/job table).
- **Relevant files:** [`lib/actions/members.ts`](lib/actions/members.ts), [`components/members/bulk-import-modal.tsx`](components/members/bulk-import-modal.tsx).
- **Proposed solution:** Return per-row outcome statuses (`rowIndex`, `outcome: 'imported' | 'skipped' | 'failed'`, `error`) from the transactional batch RPC, optionally store `import_batches` audit logs (`actor_user_id`, `branch_id`, `counts`, `created_at`), and expose downloadable row-level execution reports.
- **Acceptance test:** Simulated single-row write failures report the exact failed row index & reason on Stage 3 (`Results`) and allow downloading a complete per-row CSV report.

### 4.8 Branch Authorization, Data Privacy & Server Onboarding Persistence
- **Branch authorization:** Multi-branch managers restricted to specific branches must have `targetBranchId` validated server-side against `authContext.branchIds` (`getAuthorizedActionContext`), and Stage 1 requires explicit selection rather than auto-picking `branches[0]` when `"All Branches"` is active.
- **Data privacy:** No member CSV rows are logged to browser console or sent automatically to external AI endpoints; future server endpoints handling raw uploaded spreadsheets must purge temp buffers after processing and redact PII from structured server logs.
- **Onboarding dismissal persistence:** Currently [`setup-onboarding-modal.tsx`](components/dashboard/setup-onboarding-modal.tsx) stores session dismissal in `sessionStorage` (`gymapra_setup_dismissed_${scopeKey}`) and completion in `localStorage`; cross-device persistence belongs in user/gym preference metadata (Section 6.6).

---

## 5. Role, Permission & Audit Logging Notes

### 5.1 Role-Based Financial & Action Gating
- **Where observed:** [`lib/auth/capabilities.ts`](lib/auth/capabilities.ts), [`app/app/[gymId]/members/page.tsx`](app/app/[gymId]/members/page.tsx), [`components/members/members-table-client.tsx`](components/members/members-table-client.tsx)
- **Current status:**
  - Updated in Run 2 so `app/app/[gymId]/members/page.tsx` resolves `canManageMembers = hasCapability(role, "members:manage")` and `canViewFinancials = hasCapability(role, "financial:view") || hasCapability(role, "payments:record")`.
  - Roles lacking `members:manage` (e.g., `trainer`) no longer see `Add member` or `Bulk import` controls or receive serialized `outstandingDues`.
  - Direct Call (`tel:`) and WhatsApp (`wa.me`) links remain client-side; outreach audit logging remains deferred if staff communication logs are required later.

---

## 6. Dashboard V3 Backend & Aggregation Gaps (`app/app/[gymId]/dashboard/page.tsx`)

### 6.1 Missing Dashboard Expenses Query & Net Cash Movement
- **Where observed:** [`app/app/[gymId]/dashboard/page.tsx`](app/app/[gymId]/dashboard/page.tsx), [`components/dashboard/dashboard-view-client.tsx`](components/dashboard/dashboard-view-client.tsx), `app/app/[gymId]/reports` (expenses table/queries exist in Reports but not Dashboard)
- **Current behavior:**
  - `dashboard/page.tsx` queries `payments` for confirmed month-to-date and today collections plus active-contract pending dues, but does **not** query `public.expenses`.
  - To prevent misleading `"₹0"` expenses or conflating gross collections with net profit/cash flow, `Financial overview` omits `Expenses` and `Net cash` and renders only real recorded collections (`Collected (Month)`, `Collected today`) and `Pending dues`.
- **Proposed backend correction & acceptance tests:**
  - Add a role-gated branch/gym `expenses` aggregate query in `dashboard/page.tsx` (`canRecordPayments || canViewFinancials`) summed for the active IST month and chart buckets, computing `netCash = collectedThisMonth - expensesThisMonth`.
  - Acceptance test: unauthorized roles receive `null` for `expensesThisMonth` and `netCash`, while owners see real recorded expenses and distinct `Collected` vs `Expenses` vs `Net cash` readouts.

### 6.2 7+ Day Inactivity Detection vs. 60-Day Attendance Window
- **Where observed:** [`app/app/[gymId]/dashboard/page.tsx`](app/app/[gymId]/dashboard/page.tsx) (60-day `attendance` window query)
- **Current behavior:**
  - Because `dashboard/page.tsx` only fetches the trailing 60 days of check-in timestamps, an active member with zero check-ins in the last 7 or 15 days could be genuinely inactive or could simply lack older history in the query window (or be a brand-new enrollment).
  - Run 3 removes the misleading 15+ day inactivity row from `Requires attention` until an exact `last_check_in_date` query + grace window since `membership.start_date` / `member.created_at` exists.
- **Proposed backend correction & acceptance tests:**
  - Create a scoped SQL view/RPC computing each active member's lifetime `last_check_in_date`, excluding members enrolled within the past 7 days, and counting `Not visited (7+ days)`.
  - Acceptance test: a newly enrolled member (Day 2) is not flagged as inactive; an active member enrolled 10+ days ago with `last_check_in_date` >= 7 days old increments the alert count.

### 6.3 Expired vs. Unassigned Member Counts in `Members overview` & `Requires attention`
- **Where observed:** [`app/app/[gymId]/dashboard/page.tsx`](app/app/[gymId]/dashboard/page.tsx) (`memberships` query filtered with `.eq("status", "active")`)
- **Current behavior:**
  - Because `dashboard/page.tsx` filters `memberships` by `.eq("status", "active")`, expired DB contracts (`status = 'expired'`) are excluded from `Members overview`, leaving only mutually exclusive `Active` (`daysLeft > 7`) and `Expiring soon` (`0 <= daysLeft <= 7`) plus an explanatory note when additional non-active members exist.
  - Likewise, `Requires attention` omits `Expired memberships` and keeps `unassignedCount` scoped to members without an active plan.
- **Proposed backend correction & acceptance tests:**
  - Fetch latest non-cancelled membership status per member so `Members overview` and `Requires attention` truthfully distinguish `Active`, `Expiring soon`, `Expired`, and `Unassigned` without double counting.
  - Acceptance test: `Active + Expiring soon + Expired + Unassigned` equals total non-deleted gym/branch members with zero overlap.

### 6.4 Dashboard Enrollment Discount & Dues Discrepancy
- **Where observed:** [`app/app/[gymId]/dashboard/page.tsx`](app/app/[gymId]/dashboard/page.tsx) (dues computation from `membership_plans.price - confirmed_paid`)
- **Current behavior:**
  - Shares the same schema limitation documented in Section 2.1: discounts recorded during `quickEnrollMemberAction` are stored only in `notes`, not on `public.memberships`, so Dashboard `Pending dues` can overstate dues for discounted plans.
- **Proposed backend correction & acceptance tests:**
  - Align Dashboard `pendingDuesTotal` and `unpaidBalancesCount` with the persisted `net_payable` column proposed in Section 2.1.

### 6.5 Period-over-Period Financial & Attendance Comparisons
- **Where observed:** [`app/app/[gymId]/dashboard/page.tsx`](app/app/[gymId]/dashboard/page.tsx)
- **Current behavior:**
  - Run 3 removes fabricated or incomplete comparison delta pills (`+12%`, etc.) because previous-month revenue, previous-month attendance, and month-over-month dues snapshots are not aggregated cleanly per branch/role.
- **Proposed backend correction & acceptance tests:**
  - Implement server-side prior-period comparison aggregates in IST (previous MTD revenue, previous 7D attendance) gated by capabilities before reintroducing delta badges.

### 6.6 Server-Persisted Onboarding Checklist Dismissal
- **Where observed:** [`components/dashboard/setup-onboarding-modal.tsx`](components/dashboard/setup-onboarding-modal.tsx) (`useSetupCompletionState`, `sessionStorage` + `localStorage`)
- **Current behavior:**
  - Inline `"Get your gym ready"` onboarding dismissal currently persists in client `sessionStorage` (`gymapra_setup_dismissed_${scopeKey}`) per browser tab/session, while completion persists via `plansCount >= 1 && membersCount >= 1` plus `localStorage`.
- **Proposed backend correction & acceptance tests:**
  - Add a user/gym-scoped preference flag (`gyms.onboarding_dismissed_at` or `gym_staff_preferences`) if cross-device persistent dismissal is desired.
  - Acceptance test: dismissing onboarding persists across browsers/devices for that gym/user while remaining automatically hidden once plans and members exist.

---

## 7. Unified Reports Backend & Authorization Gaps (`app/app/[gymId]/reports`)

### 7.1 Unreliable Pending Dues & Missing Agreed Fees / Discount Persistence
- **Affected reports:** Financial tab `Pending dues` KPI and `Pending Dues by Plan` breakdown (previously in `components/reports/financial-reports-client.tsx`).
- **Current data source:** `app/app/[gymId]/reports/financial/page.tsx` computed `dueAmount = Math.max(0, membership_plans.price - sum(confirmed_payments))`.
- **Missing capability:** `public.memberships` does not store `plan_price_snapshot`, `discount_amount`, or `net_payable` (`supabase/migrations/20260922000003_v2_operational_schema.sql`), whereas `quickEnrollMemberAction` subtracts discounts only inside `notes`.
- **Financial & UX impact:** Fully paid discounted enrollments falsely report pending dues equal to the discount; historical dues also mutate if plan pricing changes. Both `Pending dues` KPI and `Pending Dues by Plan` are withheld from Unified Reports (`components/reports/unified-reports-client.tsx`) until persisted balance columns exist.
- **Required verification:** Persist `net_payable` on `public.memberships`, verify zero false dues after discounted cash/UPI enrollments across `/reports`, `/members`, and `/follow-ups`.

### 7.2 Server-Side Report Aggregation & Query Pagination Limits
- **Affected reports:** Overview, Financial, Members, and Attendance trends across wide date ranges (`This year`, multi-year `Custom range`).
- **Current data source:** `app/app/[gymId]/reports/page.tsx` queries `attendance` with `.limit(5000)` and loads raw `payments`, `expenses`, `members`, and `memberships` rows for client-side filtering.
- **Missing capability:** Parameterized SQL RPCs / indexed materialized aggregates grouped by date bucket, branch, method, expense category, and plan in `Asia/Kolkata` timezone without a 5,000-row ceiling.
- **Financial & UX impact:** Gyms exceeding 5,000 check-ins trigger the truncation notice for wide ranges; loading full transaction logs scales poorly over multiple years.
- **Required verification:** Benchmark server-side RPC aggregation on >10,000 check-ins and >5,000 payments/expenses matching current IST date-range boundaries and RLS branch scopes.

### 7.3 Member Demographic Distributions (`Gender` & `Age`)
- **Affected reports:** `Gender distribution` and `Age distribution` cards from prototype (omitted from `UnifiedReportsClient`).
- **Current data source:** `public.members` (`supabase/migrations/20260922000001_v2_identity_schema.sql`).
- **Missing capability:** Nullable `gender` and `date_of_birth` columns and matching Zod form schemas in `lib/actions/members.ts`.
- **Required verification:** Verify unknown/null buckets remain mutually exclusive and sum to 100% of scoped member records once columns ship.

### 7.4 Renewal Rate %, Cohort Retention & Historical Expired Classification
- **Affected reports:** `Renewal rate`, `Cohort retention`, `Memberships expired` event count, and distinguishing `Expired` vs `Unassigned` inside `Current membership status`.
- **Current data source:** `public.memberships` queried in `app/app/[gymId]/reports/page.tsx`.
- **Missing capability:** Dedicated `renewed_from_membership_id` lineage, scheduled/trigger-based expiration transitions when `end_date < todayIST`, and lifetime member-status snapshots per date interval.
- **Financial & UX impact:** Existing heuristic (`other.startDate >= m.endDate` or `status = 'renewed'`) conflates plan upgrades, multi-month re-joins, and un-transitioned past contracts. Replaced in Run 4 with truthful `New member registrations`, mutually exclusive active/expiring/no-valid-plan snapshot, and `Popular active plans`.
- **Required verification:** Test cohort renewal numerator/denominator invariants across renewals, mid-cycle upgrades, cancellations, and lapsed gaps.

### 7.5 Hourly Peak Attendance Aggregation & 7+ Day Inactivity Detection
- **Affected reports:** `Peak gym hours` heatmap and `Not visited (7+ days)` / `Inactive Members` cards (withheld from `UnifiedReportsClient`).
- **Current data source:** `public.attendance` (`check_in_time TIMESTAMPTZ`, capped at 5,000 rows in `reports/page.tsx`).
- **Missing capability:** SQL-level IST hour-of-day (`EXTRACT(HOUR FROM check_in_time AT TIME ZONE 'Asia/Kolkata')`) bucketed aggregation RPC, plus lifetime `last_check_in_date` lookup with enrollment grace-period filtering.
- **Security & UX impact:** Previous `reports-overview-client.tsx` split raw ISO timestamps on `":"` (misclassifying hours) and treated members with missing history outside query bounds or newly joined members as `"inactive"`.
- **Required verification:** Validate IST hour bucketing across midnight UTC boundaries and confirm Day-1..Day-6 enrollments are excluded from 7+ day inactivity alerts.

### 7.6 Role Authorization & Financial Permission Boundary Review (`manager` Role)
- **Affected reports & routes:** [`lib/auth/capabilities.ts`](lib/auth/capabilities.ts), [`app/app/[gymId]/reports/page.tsx`](app/app/[gymId]/reports/page.tsx), [`app/app/[gymId]/reports/financial/page.tsx`](app/app/[gymId]/reports/financial/page.tsx), [`app/app/[gymId]/expenses`](app/app/[gymId]/expenses/page.tsx).
- **Current data source:** `ROLE_CAPABILITIES` in `lib/auth/capabilities.ts`.
- **Finding for Security Sprint:** `manager` holds `reports:view`, `expenses:manage`, `payments:record`, and `payments:manage`, yet intentionally lacks `financial:view` (only `owner` and `partner` hold `financial:view`). Previously `reports/financial/page.tsx` only checked `reports:view`, exposing full gym payments & expenses to `manager`. Run 4 now strictly enforces `financial:view` on financial queries, props, tabs, redirects, and exports — while noting for the security team that `manager` still accesses `/payments` and `/expenses` operational routes outside Reports.
- **Required verification:** Decide whether `manager` policy should grant explicit `financial:view` or restrict operational summary totals across `/payments` and `/expenses`, and verify matching integration tests across all 5 roles (`owner`, `partner`, `manager`, `staff`, `trainer`).

### 7.7 Detailed Multi-Horizon PDF Business Reports (`1 month`, `3 months`, `6 months`, `1 year`) & Exports
- **Affected reports:** `Detailed business reports` Coming Soon card at the bottom of [`components/reports/unified-reports-client.tsx`](components/reports/unified-reports-client.tsx) (Run 4A removes active CSV/Print controls from the top Reports bar while preserving `downloadCSV` / `computeSafeComparison` inside [`lib/reports/report-utils.ts`](lib/reports/report-utils.ts) for existing utilities/other modules).
- **Missing capability:** Server-side generation of multi-horizon (`1 month`, `3 months`, `6 months`, `1 year`) PDF business performance statements covering collections, expenses, membership performance, and attendance across authorized gym/branch scopes.
- **Required verification:** Verify downloaded PDF statements enforce exact gym/branch RLS boundaries, exclude financial sections when `!financial:view`, reconcile totals against underlying payments/expenses ledger entries, and handle empty/multi-year datasets cleanly without timeouts.

---

## 8. First Complete UI Release Sprint Findings (Modules 1–10)

### 8.1 Member Follow-Up Contact History Table (`member_follow_ups`)
- **Affected pages:** [`app/app/[gymId]/members/[memberId]/page.tsx`](app/app/[gymId]/members/[memberId]/page.tsx), [`components/members/member-profile-client.tsx`](components/members/member-profile-client.tsx), [`components/follow-ups/follow-ups-client.tsx`](components/follow-ups/follow-ups-client.tsx).
- **Current behavior:** Follow-up call outcomes, contact timestamps, and promised payment dates exist only in browser `localStorage` (`gymapra_followup_${memberId}`) with no Supabase `member_follow_ups` table. Member Profile omits the Follow-up card rather than presenting browser-local or mock contact logs as persisted database records.
- **Proposed backend changes:** Create `public.member_follow_ups` (gym/branch RLS scoped, storing `member_id`, `outcome`, `notes`, `promised_date`, `logged_by`, `created_at`) and wire server actions for Follow-ups & Member Profile.

### 8.2 Persistent Promotional Offers Table (`public.membership_offers`)
- **Affected pages:** [`app/app/[gymId]/memberships/page.tsx`](app/app/[gymId]/memberships/page.tsx), [`components/memberships/plans-manager-client.tsx`](components/memberships/plans-manager-client.tsx), [`components/memberships/memberships-client.tsx`](components/memberships/memberships-client.tsx).
- **Current behavior:** Offers & promotions persist only in `localStorage` (`gymapra_offers_${gymId}`), do not sync across devices/staff, and are not enforced server-side during enrollment or renewal.
- **Proposed backend changes:** Add `public.membership_offers` with gym/branch scoping, plan eligibility mapping, redemption counters, and server-side discount validation during enrollment/renewal.

### 8.3 Post-Invite Branch Access Editing & Invitation Resend (`lib/actions/invitations.ts`)
- **Affected pages:** [`app/app/[gymId]/staff/page.tsx`](app/app/[gymId]/staff/page.tsx), [`app/app/[gymId]/staff/client.tsx`](app/app/[gymId]/staff/client.tsx).
- **Current behavior:** Staff branch scope (`branch_ids`) can be chosen at invitation creation time (`createStaffInvitationAction`), while `updateStaffRoleAction` updates `gym_users.role` only; no server action exists to update existing staff `user_branch_access` rows or regenerate/resend invitation links after creation.
- **Proposed backend changes:** Add capability-guarded `updateStaffBranchAccessAction` (updating `user_branch_access` with same-gym active-branch validation) and `resendStaffInvitationAction` (rotating `token_hash` cleanly on pending invitations).

### 8.4 Branch WhatsApp Number Column & Server Archive Guard (`lib/actions/branches.ts`)
- **Affected pages:** [`components/branches/branch-form-dialog.tsx`](components/branches/branch-form-dialog.tsx), [`components/branches/branch-manager-client.tsx`](components/branches/branch-manager-client.tsx).
- **Current behavior:** `public.branches` stores `phone` only (no separate `whatsapp_phone` column), and `updateBranchAction` allows `isActive: false` without checking active `members` / `gym_users` dependencies or `is_main` protection server-side (guarded in UI only).
- **Proposed backend changes:** Add optional `branches.whatsapp_phone` column if distinct contact numbers are required, and enforce `is_main` + zero active member/staff assignment checks inside `updateBranchAction` before archiving a branch.

### 8.5 Extended Gym Settings & Notification Preferences (`public.gyms`)
- **Affected pages:** [`app/app/[gymId]/settings/page.tsx`](app/app/[gymId]/settings/page.tsx), [`components/settings/settings-view-client.tsx`](components/settings/settings-view-client.tsx), [`lib/actions/gym.ts`](lib/actions/gym.ts).
- **Current behavior:** `updateGymProfileAction` persists `gyms.name` and `gyms.phone` only. Prototype fields for `logo_url`, `email`, gym `address`, `upi_id`, `bank_name`, `account_reference`, `ifsc`, custom `receipt_footer`, attendance check-in grace toggles, regional format settings, and notification toggles have no persisted columns or settings table yet.
- **Proposed backend changes:** Add optional gym metadata / payment receipt fields (or a scoped `gym_settings` table with owner-only RLS) alongside storage upload policies for `gyms.logo_url` before exposing editable controls in `SettingsViewClient`.

### 8.6 Public Legal Pages (`/privacy`, `/terms`)
- **Affected page:** [`app/page.tsx`](app/page.tsx).
- **Current behavior:** Public `/privacy` and `/terms` routes do not exist in `app/` yet (previously footer links pointed to `/login`). Rather than keeping misleading or 404 routes, those links were omitted from the landing page footer until legal copy routes are published.
- **Proposed additions:** Add dedicated static legal pages (`app/privacy/page.tsx`, `app/terms/page.tsx`) and restore footer links once approved legal text is provided.

---

## 9. SEC-03/04-R1 Operational Remediation & Batch 07 Member Portal Deferrals

### 9.1 Member Portal Online UPI Payment Claims (`submitMemberUpiPaymentAction` & `PayDuesModal`)
- **Affected modules:** [`lib/actions/payments.ts`](lib/actions/payments.ts) (`submitMemberUpiPaymentAction`), [`components/portal/pay-dues-modal.tsx`](components/portal/pay-dues-modal.tsx).
- **Current behavior:** Under SEC-03/04 fail-closed RLS, direct `authenticated` `INSERT` on `public.payments` is revoked. No dedicated `SECURITY DEFINER` RPC exists yet for member-submitted UPI claims (`submit_member_upi_payment_v1`), so `submitMemberUpiPaymentAction` and `PayDuesModal` are explicitly disabled for now and instruct members to pay at the gym front desk.
- **Deferred Batch 07 requirements:** Implement `submit_member_upi_payment_v1` (`SECURITY DEFINER`, caller `auth.uid()` linked to target `member_id`, pending-only insert, verified remaining dues check via `_compute_membership_due_locked`, idempotency key + fingerprint verification, gym UPI configuration validation) and re-enable `PayDuesModal`.

### 9.2 Member Portal Invitations & Account Claim Links (`createMemberInvitationAction`, `acceptMemberClaimAction`)
- **Affected modules:** [`lib/actions/invitations.ts`](lib/actions/invitations.ts), [`app/invite/member/[token]/page.tsx`](app/invite/member/[token]/page.tsx), [`supabase/proposals/20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql`](supabase/proposals/20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql).
- **Current behavior:** Direct client `invitations` INSERT and `accept_member_claim_v2` execution are intentionally revoked in SEC-03/04 (`member` portal authentication claims deferred). `quick_enroll_member_v1` no longer generates unusable `role = 'member'` invitations, `createMemberInvitationAction` and `acceptMemberClaimAction` return explicit disabled errors, and `/invite/member/[token]` displays an unavailable notice.
- **Deferred Batch 07 requirements:** Design and deploy an explicit phone/OTP or verified-email member claim handshake (`create_member_invitation_v2` + `accept_member_claim_v2`) with single-use expiry, anti-enumeration rate limiting, and audit logging.

### 9.3 Attendance Grace Override Reason Persistence
- **Affected modules:** [`lib/actions/attendance.ts`](lib/actions/attendance.ts), `quick_manual_checkin_v1`.
- **Current behavior:** Verified `public.attendance` schema does not contain an `override_reason` column (`id, branch_id, member_id, check_in_date, check_in_time, check_in_method, verified_by, created_at, gym_id, status`). `overrideReason` is accepted cleanly by action validation and deferred until the schema extension is approved.
- **Deferred requirement:** Add nullable `override_reason text` + `is_override boolean` columns to `public.attendance` and persist them inside `quick_manual_checkin_v1` when `p_is_override = true`.

### 9.4 Permanent Plan Deletion vs. Archival (`deletePlanAction`)
- **Affected modules:** [`lib/actions/plans.ts`](lib/actions/plans.ts), [`components/memberships/plans-manager-client.tsx`](components/memberships/plans-manager-client.tsx).
- **Current behavior:** Hard `DELETE` on `public.membership_plans` is intentionally blocked in SEC-03/04 to preserve historical contract/financial integrity. `deletePlanAction` sets `is_active = false` cleanly, and UI actions surface explicit archival terminology.
