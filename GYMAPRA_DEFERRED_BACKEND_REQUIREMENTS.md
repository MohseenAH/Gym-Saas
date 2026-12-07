# GymApra V2 — Deferred Backend Requirements Register

**Updated through:** Run 4A (Reports Mobile Layout Corrections)  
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

## 4. Bulk Import V2 Limitations

### 4.1 Excel Parsing, Financial & Membership Migration Deferred
- **Where observed:** [`components/members/bulk-import-modal.tsx`](components/members/bulk-import-modal.tsx), [`lib/actions/members.ts`](lib/actions/members.ts) (`previewBulkImportMembersAction`, `bulkImportMembersAction`)
- **Current behavior:**
  - Existing workflow strictly imports `.csv` contact rows (`Full Name, Phone, Email, Notes`, max 500 rows) as unassigned members with pending portal invitations.
  - `.xlsx`/`.xls` parsing, plan matching, historical start/end date assignment, opening payments, and pending balance migration are not supported in backend actions.
- **Proposed backend correction & acceptance tests:**
  - Implement transactional batch RPC/server action supporting plan resolution, membership contract creation, opening payment ledger entries, and idempotency keys under RLS in the dedicated Bulk Import V2 backend sprint.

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
