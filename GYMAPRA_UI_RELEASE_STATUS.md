# GymApra V2 — First Complete UI Release Status Tracker

**Branch:** `ui/prelaunch-refinement`  
**Target App:** `v2/`  
**Design Freeze:** `gymapra-v2-final-ui-prototypes.zip`  
**Preserved Foundation (Runs 1–5A):** Shared KPI & Expandable Member Cards (`KpiCard`, `KpiGrid`, `ExpandableMemberCard`, `MemberCardGrid`), Members V4, Add & Edit Member forms (`QuickEnrollModal`, `EditMemberModal`, `ResponsiveMemberDialog`), Dashboard V3, Unified Reports + Run 4A mobile fixes, Bulk Import V2 + Assisted Onboarding.

## Baseline Checks (Before Sprint Edits)
- `npm run typecheck` (`tsc --noEmit`): Passed (`0` errors).
- `npm run test:unit`: `31/32` test files passed (`335/338` tests passed). Pre-existing failures in `tests/unit/setup-onboarding-modal.test.ts` (3 SSR `createPortal` assertions).
- `npx eslint --quiet` on `components/members/member-profile*.tsx` and `app/app/[gymId]/members/[memberId]/page.tsx`: Passed (`0` errors). Repo-wide `npm run lint -- --quiet` has pre-existing `react-hooks/set-state-in-effect` errors in untouched files (e.g., `components/dashboard/dashboard-live-timestamp.tsx`).

---

## Module Implementation Tracker

| # | Module | Prototype Reference | Classification | Status | Key Verification |
|---|---|---|---|---|---|
| 1 | Member Profile | `gymapra-member-profile-prototype.html` | Major UI refinement required | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/member-profile-ui.test.ts` (2/2) passed |
| 2 | Memberships | `gymapra-memberships-option-b-v2.html` | Major UI implementation | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/memberships-ui.test.ts` (8/8) passed |
| 3 | Payments & Receipts | `gymapra-payments-option-b.html` | Major UI implementation | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/payments-ui.test.ts` (2/2) passed |
| 4 | Expenses | `gymapra-expenses-prototype-v2.html` | Minor refinement required | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/expenses-ui.test.ts` (7/7) passed |
| 5 | Follow-ups & Dues | `gymapra-follow-ups-prototype-v2.html` | Major UI implementation | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/follow-ups-ui.test.ts` (1/1) passed |
| 6 | Attendance | `gymapra-attendance-prototype.html` | Minor refinement required | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/attendance-ui.test.ts` + `attendance-gating.test.ts` (16/16) passed |
| 7 | Staff & Invitations | `gymapra-staff-invitations-prototype.html` | Major UI refinement required | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/staff-ui.test.ts` + `rbac.test.ts` + `invitation-url.test.ts` (26/26) passed |
| 8 | Branch Management | `gymapra-branch-management-prototype.html` | Major UI refinement required | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/branches-ui.test.ts` + `branch-context.test.ts` (11/11) passed |
| 9 | Settings | `gymapra-settings-complete-prototype-v3.html` | Major UI refinement required | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/settings-ui.test.ts` (3/3) passed |
| 10 | Landing Page | `gymapra-landing-page-prototype.html` | Major UI refinement required | Completed | `eslint --quiet`, `tsc --noEmit`, `tests/unit/landing-ui.test.ts` (1/1), `next build` passed |

---

## Module Notes

### Module 1 — Member Profile (Completed)
- **Modified/Created files:** `components/members/member-profile-sections.tsx`, `components/members/member-profile-overview-cards.tsx`, `components/members/member-profile-client.tsx`, `tests/unit/member-profile-ui.test.ts`.
- **Completed alignment:**
  - Replaced dark `bg-zinc-950` + `/images/auth-gym-dumbbells.jpg` hero banner and duplicate mobile logo header with a crisp solid identity card (avatar/initials, full name, phone, membership status badge, access-restricted badge when inactive/suspended, multi-branch badge only when `branches.length > 1`, `Call`, `WhatsApp`, `Edit profile`).
  - Removed visible `#shortMemberId`, `"Copy Member ID"`, `MemberAccountCard` portal boilerplate, `"DB pending"` placeholders, and separate 4th `History` tab.
  - Aligned to strictly 3 tabs (`Overview`, `Payments`, `Attendance`), reused `KpiGrid` + `KpiCard` (`solid`, `density="responsive"`), `ResponsiveMemberDialog` (Quick Record Payment), `EditMemberModal`, `RenewMembershipModal`, `ReceiptModal`, and added a real 7-day IST attendance strip on the `Attendance` tab.
  - Preserved subscription history access via `History (N)` inside `Membership` card (`membership` sub-view).
- **Backend/capability notes:**
  - `public.members` lacks persisted `gender`, `date_of_birth`, `address`, `emergency_contact_*` (tracked in `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 1.1).
  - Follow-up contact logs do not yet exist in Supabase (only `localStorage` in Follow-ups); omitted on Member Profile rather than fabricating DB records.
  - Member profile `payments` / `outstandingDues` remain gated only by UI action capability (`canRecordPayments`); `financial:view` check on member detail page belongs to backend security review.

### Module 2 — Memberships (Completed)
- **Modified/Verified files:** `components/memberships/memberships-client.tsx`, `components/memberships/plans-manager-client.tsx`, `tests/unit/memberships-ui.test.ts`.
- **Completed alignment:**
  - Implemented Option B V2 layout with `Overview` and `Plans & Offers` pilltabs, URL param compatibility (`?view=plans`), solid `KpiGrid` + `KpiCard` (`density="responsive"`), conditional hiding of `Trial` and `Unassigned` KPIs when `0`, SVG donut `Plan distribution` chart with `--chart-1..6`, `Active offers` overview panel, and `Current plans` list with `View members` plan filtering.
  - Replaced separate desktop table + mobile grouped drawer with shared `MemberCardGrid` + `ExpandableMemberCard`, preserving `Manage / Renew`, `Assign plan`, `Bulk assign`, `Call`, `WhatsApp`, and `View profile` while removing `#memberCode` badges.
  - Refined `PlansManagerClient` to sync cleanly with server `plans` updates (eliminating stale `useState` mirror on edit/versioning), preserve `Edit`, `Archive`/`Restore`, and conditional `Delete`, and remove fictional hardcoded `New Year Special` / `Referral Discount` localStorage seed offers.
- **Backend/capability notes:**
  - Promotional `offers` remain stored locally in browser `localStorage` (`gymapra_offers_${gymId}`) with honest UI notice until database offer tables are created.
  - `totalDue` per membership remains subject to `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 2.1 (`net_payable` snapshot).

### Module 3 — Payments & Receipts (Completed)
- **Modified/Created files:** `components/payments/payments-ledger-client.tsx`, `components/payments/receipt-modal.tsx`, `tests/unit/payments-ui.test.ts`.
- **Completed alignment:**
  - Implemented Option B Payments layout with inline period selector (`Today`, `Last 7 days`, `This month`, `Last month`, `This year`, `Custom range`, `All time`), solid `KpiGrid` + `KpiCard` (`density="responsive"`), `Collection trend` interactive bucket bar chart, `Collection methods` donut with method filtering, and simplified desktop/mobile expandable payment ledger.
  - Preserved `RecordPaymentModal`, `VerifyPaymentDrawer` queue/actions, staff/owner recorder attribution, WhatsApp share, UTR copy, and `ReceiptModal` while removing internal member code hashes and duplicate `Amount` blocks inside `ReceiptModal`.
- **Backend/capability notes:**
  - Gym-wide `Pending dues` KPI remains omitted on Payments ledger due to `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 2.1; `gyms.logo_url` is not in schema yet (`ReceiptModal` displays gym monogram/name cleanly).

### Module 4 — Expenses (Completed)
- **Modified/Verified files:** `components/expenses/expense-overview-client.tsx`, `tests/unit/expenses-ui.test.ts`.
- **Completed alignment:**
  - Moved the reporting period selector (`This month` default) and optional branch filter directly alongside the `Expenses` page heading and `Add Expense` action.
  - Upgraded the two KPI cards (`Total Expenses` and `Number of Expenses`) to shared `KpiGrid columns="2"` + `KpiCard solid density="responsive"` for crisp B-Inline mobile / compact stacked desktop rendering across all 4 solid themes.
  - Preserved `ExpenseTrendChart` (`Line` / `Bar`), `ExpenseCategoryDonutChart`, `"Expense Reports"` & `"Manage Categories"` shortcuts, `Recent Expenses`, `"View All Expenses"`, and `RecordExpenseModal` / `ViewExpenseModal` / `EditExpenseModal` / `DeleteExpenseModal`.
- **Backend/capability notes:**
  - Existing `expenses` queries, IST coverage windows, and capability checks (`expenses:manage`, `canDelete`) preserved unchanged.

### Module 5 — Follow-ups & Dues (Completed)
- **Modified/Created files:** `components/follow-ups/follow-ups-client.tsx`, `tests/unit/follow-ups-ui.test.ts`.
- **Completed alignment:**
  - Implemented finalized Follow-ups V2 3-tab structure (`Follow-ups`, `Activity logs`, `Scripts`) using semantic tokens and shared `KpiGrid` + `KpiCard` (`solid`, `density="responsive"`, conditional `Trial ending` KPI).
  - Upgraded member queue cards to compact expandable cards showing multiple follow-up reason pills, expiry date, pending balance, `Call`, `WhatsApp`, `View profile`, `Log outcome`, `Collect dues`, and `Renew` without visible `member.code` hashes or redundant `"Stay Connected"` / delete clutter.
  - Added dedicated `Scripts` tab with live preview (`ResponsiveMemberDialog`) and browser-local customization/reset, plus `Activity logs` tab with honest browser-local storage disclosure.
- **Backend/capability notes:**
  - `Not Visited` queue category omitted cleanly (requires lifetime `last_check_in_date` RPC/grace period); follow-up outcomes/scripts remain browser-local (`localStorage`) until `public.member_follow_ups` is implemented (`GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 8.1); dues calculation remains subject to Section 2.1.

### Module 6 — Attendance (Completed)
- **Modified/Created files:** `components/attendance/staff-checkin-client.tsx`, `tests/unit/attendance-ui.test.ts`.
- **Completed alignment:**
  - Updated `Quick Check-In | History` to clean underline tabs, sorted unchecked members ahead of already checked-in members, removed visible `#memberCode` badges and `"Member Code"` table column, gated branch display to multi-branch workspaces, and restricted `Undo` controls strictly to `selectedDate === todayDate`.
  - Preserved `QrComingSoonDialog`, `GraceOverrideDialog`, `UndoCheckInDialog`, IST timestamps/period badges, `staffCheckInAction`, and `undoCheckInAction`.
- **Backend/capability notes:**
  - Dynamic QR attendance remains a Coming Soon informational dialog cleanly aligned with scope boundaries.

### Module 7 — Staff & Invitations (Completed)
- **Modified/Created files:** `app/app/[gymId]/staff/client.tsx`, `tests/unit/staff-ui.test.ts`.
- **Completed alignment:**
  - Upgraded team KPIs to shared `KpiGrid` + `KpiCard` (`solid`, `density="responsive"`, B-Inline on mobile / compact stacked on desktop) across `Staff` and `Invitations` pilltabs.
  - Refined staff and pending invitation rows/cards to compact responsive cards with expandable permission summaries, crisp role/status badges, `Edit role` (`ResponsiveMemberDialog` wired to `updateStaffRoleAction`), `Deactivate / Reactivate` (`toggleStaffStatusAction`), `Revoke` (`RevokeInvitationDialog`), `Invite staff` (`InviteStaffModal`), and a read-only banner when `!canManageStaff && !canManageInvites`.
- **Backend/capability notes:**
  - `lib/actions/invitations.ts` exposes `createStaffInvitationAction`, `revokeInvitationAction`, `toggleStaffStatusAction`, and `updateStaffRoleAction`; post-invite `user_branch_access` editing and token regeneration/email resend are not yet supported and are documented in `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 8.3.

### Module 8 — Branch Management (Completed)
- **Modified/Created files:** `components/branches/branch-manager-client.tsx`, `tests/unit/branches-ui.test.ts`.
- **Completed alignment:**
  - Replaced legacy stacked KPIs and translucent card surfaces with shared `KpiGrid` + `KpiCard` (`solid`, `density="responsive"`, B-Inline on mobile / compact stacked on desktop) when managing multiple branches, and compact single-branch guidance (`"Opening another location?"`) for single-location workspaces.
  - Implemented `Active (N)` / `Archived (M)` / `Attention (K)` filter pills, optional branch search (for 3+ branches), solid branch cards with members/staff stats, `View members`, `Open` / `Switch`, `Edit`, and a `ResponsiveMemberDialog` `Manage branch` flow (`updateBranchAction`) blocking archive of primary or member/staff-occupied branches.
  - Preserved strict `canManageBranches` (with read-only banner) and `canViewFinancials` gating on `This month` collections and pending UPI verification alerts.
- **Backend/capability notes:**
  - `branches.whatsapp_phone` (separate WhatsApp number from primary phone) and server-side archive dependency enforcement remain tracked in `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 8.4.

### Module 9 — Settings (Completed)
- **Modified/Created files:** `components/settings/settings-view-client.tsx`, `tests/unit/settings-ui.test.ts`.
- **Completed alignment:**
  - Refined settings layout using grouped navigation (`General`, `Communication`, `Preferences`), compact Gym Identity summary card, solid semantic surfaces, and `ResponsiveMemberDialog` live receipt and WhatsApp message sample previews.
  - Removed redundant inline Plan Creation and Quick Add Branch CRUD forms from Settings in favor of focused cross-links to `Memberships > Plans & Offers` and `Branch Management`, while preserving real `updateGymProfileAction` (`Gym Name`, `Primary Contact Phone / WhatsApp`), `useGymTheme()` (`Titanium Chalk`, `Glacier Frost`, `Obsidian Champagne`, `Obsidian Ember` solid preview swatches with zero wallpaper controls), `redeemPilotCodeAction`, and `logoutAction`.
  - Withheld unsupported settings forms (`logo_url`, `email`, `address`, `upi_id`, `bank_*`, notification toggles) rather than simulating persisted saves.
- **Backend/capability notes:**
  - Extended gym profile/payment/notification preferences remain documented in `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 8.5.

### Module 10 — Landing Page (Completed)
- **Modified/Created files:** `app/page.tsx`, `components/landing/landing-navbar.tsx`, `components/landing/landing-faq.tsx`, `tests/unit/landing-ui.test.ts`.
- **Completed alignment:**
  - Refined `HomePage` with page-level SEO metadata, solid header navigation (`Features`, `Getting started`, `FAQ`), working `Login` (`/login`) and `Start 14-Day Free Trial` (`/signup`) CTAs, a lightweight static `Sample workspace` preview (preserving scope without duplicating the full authenticated app), 6-card feature grid covering real GymApra modules, 3-step onboarding & CSV migration section, configured WhatsApp/Email/Phone support via `COMPANY_CONTACT`, updated accessible `LandingFaq`, and truthful footer links without unimplemented `/privacy` or `/terms` placeholders.
- **Backend/capability notes:**
  - Public `/privacy` and `/terms` pages are tracked in `GYMAPRA_DEFERRED_BACKEND_REQUIREMENTS.md` Section 8.6.

---

## Final Sprint Verification Summary
- `npx eslint --quiet` on all Module 1–10 touched source and unit-test files: Passed (`0` errors). Repo-wide `npm run lint -- --quiet` retains pre-existing `react-hooks/set-state-in-effect` errors in untouched pre-sprint files.
- `npm run typecheck` (`tsc --noEmit`): Passed (`0` errors).
- `npm run test:unit`: `39/40` test files passed (`352/355` tests passed). Pre-existing failures remain only in `tests/unit/setup-onboarding-modal.test.ts` (`3/5` SSR assertions matching baseline `335/338`).
- `npm run build` (`next build`): Passed (`0` errors).
