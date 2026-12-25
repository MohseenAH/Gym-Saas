# GymApra V2 — Module 01: Authentication & Onboarding Implementation Map

**Repository:** `c:\Users\Arc\.gemini\antigravity\scratch\Gym-Saas\v2`  
**Git Branch & Commit:** `ui/prelaunch-refinement` @ `06fdd44` (`redesign start`)  
**Baseline Reference:** [GYMAPRA_MODULE_01_AUTH_REFINEMENT.md](file:///c:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/GYMAPRA_MODULE_01_AUTH_REFINEMENT.md) (verified against current codebase)  
**Production Infrastructure Ready:** `https://gymapra.com` (Vercel + Hostinger DNS + Resend domain & SMTP + Supabase Auth redirect URLs + custom recovery template).  
**Mode:** Strictly read-only preparation map. Zero code, SQL, config, or dependency changes made.

---

## 1. Current Authentication Workflow Maps

1. **Owner Signup:**  
   `/` (`app/page.tsx`) → `/signup` (`app/signup/page.tsx`) → `signupOwnerAction` (`lib/actions/auth.ts:17-126`) → `signupSchema` (6+ chars, `:9-15`) → `supabase.auth.signInWithPassword` (`:39-42`) → fallback `supabase.auth.signUp` (`:48-57`, metadata `full_name`, `phone`, no `emailRedirectTo`) → fallback retry `signInWithPassword` (`:73-76`) → `supabase.rpc("create_owner_account", { p_name, p_phone, p_gym_name })` (`:96-103`) → DB creates `profiles`, `accounts` (`'starter'`), `gyms`, `branches` (`'Main Branch'`), `gym_users` (`'owner'`) → `redirect("/app/${gymId}/dashboard")` (`:122`) or `/select-workspace` (`:125`).
2. **Email Verification (Current Compatibility):**  
   If Supabase "Confirm email" is enabled, `signUp` returns `session: null`; `signupOwnerAction:73-84` catches `"email not confirmed"` and returns a developer-facing message (`"disable 'Confirm email' in Supabase Dashboard..."`). No `emailRedirectTo` is passed to `signUp`; confirmation callback uses `/auth/callback` (`app/auth/callback/route.ts:46`) -> `resolvePostLoginRedirect` (`:77`) -> `/onboarding` or `/app/[gymId]/dashboard`.
3. **Owner Onboarding (Currently Broken):**  
   Authenticated 0-workspace user → `/onboarding` (`app/onboarding/page.tsx` + `onboarding-form.tsx`) → `completeOnboardingAction` (`lib/actions/onboarding.ts:16-182`) → `getCachedUser()` (`:37`) → 5 non-transactional RLS queries (`profiles.upsert`, `accounts.insert('pro', 60d)`, `gyms.insert` [fails RLS], `branches.insert({ phone })` [missing column], `gym_users.insert`) → catch runs `rpc("create_owner_account")` (`:138`) → RPC finds orphan `accounts` row and returns `gym_id: null` (`supabase_schema.sql:169-178`) → redirects `/dashboard` (`:181`) → `resolvePostLoginRedirect` returns `/onboarding` → **infinite loop**.
4. **Login:**  
   `/login` (`app/login/page.tsx`) → `loginAction` (`lib/actions/auth.ts:133-186`) → `loginSchema` (`:128-131`) → `supabase.auth.signInWithPassword` (`:151-155`) → if safe internal `redirect` param (`isSafeInternalRedirect`, excluding `/login`, `/signup`), `redirect(redirectParam)` (`:174-181`) → else `resolvePostLoginRedirect` (`:184`) → `/app/[gymId]/dashboard`, `/portal/[gymId]/dashboard`, `/select-workspace`, or `/onboarding`.
5. **Forgot Password:**  
   `/forgot-password` (`app/forgot-password/page.tsx:9-38`) → browser `createClient()` (`lib/supabase/client.ts`) → `supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` })` (`:23-25`) → Resend SMTP delivers recovery link → shows confirmation banner (`:59-84`).
6. **Reset Password:**  
   Email link hits `/auth/callback?code=...&next=/reset-password` → `exchangeCodeForSession(code)` sets session cookies → redirects `/reset-password` (`app/reset-password/page.tsx`) → `useEffect` (`:40-88`) calls `getUser()` + `onAuthStateChange("PASSWORD_RECOVERY")` (1500ms timeout) → user submits `newPassword` (`trim().length >= 8`, `/\d/`, `/[A-Z]/`, `:94-113`) → `supabase.auth.updateUser({ password })` (`:119-121`) → `setTimeout(2000)` pushes `/login?notice=password_updated` (`:128-130`) while user is still signed in (middleware bounces `/login` to `/select-workspace`, hiding notice).
7. **Authentication Callback:**  
   `GET /auth/callback` (`app/auth/callback/route.ts:6-94`) → if `code`, `exchangeCodeForSession(code)` (`:46`), else `getUser()` (`:59`) → validates `next`/`redirect` via `isSafeInternalRedirect` (`:68`) → if empty, `/`, or `/select-workspace`, calls `resolvePostLoginRedirect` (`:70-83`) → `NextResponse.redirect` with `cookiesToSetLater` (`:85-93`).
8. **Logout & Session Handling:**  
   - **Middleware:** `proxy.ts:4-6` → `updateSession` (`lib/supabase/middleware.ts:4-155`) strips incoming `x-verified-user`, skips prefetch/static (`:18-42`), fast-redirects protected paths without auth cookies (`:61-66`), runs `supabase.auth.getClaims()` (`:100`), injects `x-verified-user` (`:112-129`), redirects authenticated `/login` & `/signup` to `/select-workspace` (`:138-142`), sets `gymapra_last_gym_id` (`:145-152`).  
   - **Logout:** `<form action={logoutAction}>` (`shell-controls.tsx`, `settings-view-client.tsx`, `onboarding/page.tsx`, `select-workspace/page.tsx`, `portal/layout.tsx`) → `logoutAction` (`lib/actions/auth.ts:188-192`) → `supabase.auth.signOut()` → `redirect("/login")`. Leaves `gymapra_last_gym_id` cookie intact.
9. **Staff Invitation Creation & Acceptance:**  
   - **Create:** `StaffClientView` / `InviteStaffModal` → `createStaffInvitationAction` (`lib/actions/invitations.ts:27-125`) → checks `invitations:manage` + `canAssignRole` + active `branches` → `generateInvitationToken()` (`lib/auth/invitations.ts:37-41`) → inserts `invitations` (omits `phone`!) → returns `buildInvitationLinks` (`inviteUrl` uses `NEXT_PUBLIC_APP_URL` or hardcoded Vercel fallback).  
   - **Accept:** `/invite/staff/[token]` (`app/invite/staff/[token]/page.tsx` calls `verifyInvitationTokenAction` → `rpc("verify_invitation_token")`) → `StaffAcceptanceClient` (`client.tsx:31-98`) runs client `getUser()` → `signUp` / `signInWithPassword` → `profiles.upsert` → `acceptStaffInvitationAction(token)` (`invitations.ts:438-470`) → server `profiles.upsert` → `rpc("accept_invitation")` (`supabase_schema.sql:48-117`) → `router.push("/app/${gym_id}/dashboard")`.
10. **Account, Gym & Branch Resolution:**  
    `GymLayout` (`app/app/[gymId]/layout.tsx:23`) & pages/actions call `getAuthorizedActionContext` (`lib/auth/guard.ts:290-312`) → `getCachedGymAuthContext(gymId)` (`React.cache`, `:77-288`) runs 5 parallel queries (`gyms`, `gym_users` + `user_branch_access`, `branches` [`is_active = true`], `profiles`, `accounts`) + 1 sequential `accounts` lookup for non-owners (`:174-183`).
11. **Role-Based Authorization:**  
    `guard.ts:302-308` enforces `hasCapability(context.role, params.capability)` (`lib/auth/capabilities.ts`) and `context.branchIds.includes(params.targetBranchId)`. Member portal routes are gated by `MemberPortalLayout` (`app/portal/[gymId]/layout.tsx:33-43`).

---

## 2. Exact Frontend and Backend File Inventory

### Frontend Routes & Components
- **Landing & Entry:** `v2/app/page.tsx`, `v2/components/landing/landing-navbar.tsx`, `v2/app/dashboard/page.tsx`, `v2/app/app/page.tsx`, `v2/app/home/page.tsx`
- **Auth Pages:** `v2/app/login/page.tsx`, `v2/app/signup/page.tsx`, `v2/app/forgot-password/page.tsx`, `v2/app/reset-password/page.tsx`, `v2/components/auth/auth-split-layout.tsx`
- **Onboarding & Selector:** `v2/app/onboarding/page.tsx`, `v2/app/onboarding/onboarding-form.tsx`, `v2/app/select-workspace/page.tsx`
- **Invitations:** `v2/app/invite/staff/[token]/page.tsx`, `v2/app/invite/staff/[token]/client.tsx`, `v2/app/invite/member/[token]/page.tsx`, `v2/app/invite/member/[token]/client.tsx`
- **Shell, Logout & Portal Boundary:** `v2/app/app/[gymId]/layout.tsx`, `v2/app/app/[gymId]/dashboard/error.tsx`, `v2/components/layout/shell-controls.tsx`, `v2/components/layout/app-shell.tsx`, `v2/components/settings/settings-view-client.tsx`, `v2/app/portal/[gymId]/layout.tsx`

### Backend, Guards, Clients & Tests
- **Middleware & Clients:** `v2/proxy.ts`, `v2/lib/supabase/middleware.ts`, `v2/lib/supabase/server.ts`, `v2/lib/supabase/client.ts`, `v2/app/auth/callback/route.ts`
- **Server Actions:** `v2/lib/actions/auth.ts`, `v2/lib/actions/onboarding.ts`, `v2/lib/actions/invitations.ts`
- **Auth Libraries:** `v2/lib/auth/guard.ts`, `v2/lib/auth/redirect.ts`, `v2/lib/auth/invitations.ts`, `v2/lib/auth/trial.ts`, `v2/lib/auth/roles.ts`, `v2/lib/auth/capabilities.ts`, `v2/lib/auth/branch-context.ts`
- **Existing Tests:** `v2/tests/unit/auth-recovery-and-redirects.test.ts`, `v2/tests/unit/invitation-url.test.ts`, `v2/tests/unit/rbac.test.ts`, `v2/tests/unit/branch-context.test.ts`, `v2/tests/unit/trial-state-machine.test.ts`, `v2/tests/integration/phase-2-invitations.test.ts`, `v2/tests/e2e/signup-and-onboarding.spec.ts`, `v2/tests/e2e/staff-invitation-lifecycle.spec.ts`, `v2/tests/e2e/member-portal-claim.spec.ts`, `v2/tests/e2e/cross-tenant-security.spec.ts`, `v2/tests/e2e/landing-and-navigation.spec.ts`

---

## 3. Supabase Function & Query Dependency Map

*(Note: Verified against local `v2/supabase_schema.sql`, `v2/supabase/master_schema.sql`, and `v2/supabase/migrations/*.sql`; `v2/gymapra_live_schema.sql` is currently 0 bytes/empty, so deployed Postgres behavior remains to be verified separately.)*

| DB Function / Entity | Parameters & Return | Local App Callers / Policy Usage | SQL Change <-> App Coupling |
| :--- | :--- | :--- | :--- |
| `create_owner_account` | `(p_name text, p_gym_name text, p_phone text DEFAULT NULL) -> jsonb` | `signupOwnerAction` (`auth.ts:96`), `completeOnboardingAction` fallback (`onboarding.ts:138`) | Adding `p_branch_name` & orphan-`accounts` repair in SQL lets `completeOnboardingAction` call RPC directly and align trial tier. |
| `verify_invitation_token` | `(p_token_hash text) -> jsonb` | `verifyInvitationTokenAction` (`invitations.ts:427`), `phase-2-invitations.test.ts:18` | None (app passes SHA-256 hash). |
| `accept_invitation` | `(p_token_hash text) -> jsonb` | `acceptStaffInvitationAction` (`invitations.ts:461`), `acceptMemberClaimAction` (`invitations.ts:495`) | Enforcing email match (staff), `FOR UPDATE` lock, `user_id IS NULL` (member), and owner role protection in SQL maps cleanly to existing RPC callers (surface clear error messages in `client.tsx`). |
| `is_gym_staff`, `is_gym_owner`, `has_branch_access`, `is_member_owner`, `get_member_branch_id` | `(uuid, uuid DEFAULT auth.uid()) -> boolean / uuid` | RLS policies across `gyms`, `branches`, `gym_users`, `user_branch_access`, `invitations`, `members`, `payments`, `memberships`, `attendance`, `expenses`, `notices` | Fixing `profiles` global `SELECT` policy (`supabase_schema.sql:1406`) requires checking staff/same-gym join in `attendance/page.tsx:86-89`. |
| `create_owner_account_v2`, `verify_invitation_token_v2`, `accept_staff_invitation_v2`, `accept_member_claim_v2` | `_v2` wrappers -> `jsonb` | **0 callers** in `v2/` | Safe to drop in SQL cleanup migration once deployed usage confirmed absent. |
| **Tables & Constraints** | `auth.users`, `profiles`, `accounts`, `gyms`, `branches`, `gym_users`, `user_branch_access`, `invitations`, `members` | Direct queries in `guard.ts`, `redirect.ts`, `invitations.ts`, `onboarding.ts`, `select-workspace/page.tsx`, `portal/layout.tsx` | `gyms` lacks `INSERT` RLS; `branches` lacks `phone` in `supabase_schema.sql:448-458`; no `auth.users` triggers exist in repo SQL. |

---

## 4. Confirmed Defects and Security Risks

### `P0` — Critical
1. **Onboarding Orphan `accounts` Infinite Loop (`lib/actions/onboarding.ts:50-182`, `supabase_schema.sql:169-178,448-458,1276-1288`):** Direct `accounts` insert commits before `gyms.insert` fails RLS (and `branches.phone` is missing), causing `create_owner_account` fallback to return `gym_id: null` and trapping users in `/onboarding` ↔ `/dashboard`.
2. **Invitation Acceptance Bypass & Race (`supabase_schema.sql:48-117`):** `accept_invitation` ignores `v_user_email` for staff invites (any authenticated user can claim), lacks `FOR UPDATE` row lock, allows `ON CONFLICT` to overwrite `owner` role or reactivate `suspended` staff, and omits `AND user_id IS NULL` on `members` linking.
3. **Fail-Open Empty `user_branch_access` (`lib/auth/guard.ts:251-256`):** Non-owner staff with `0` branch rows get all active gym branches in Next.js server actions/pages.
4. **Global `profiles` `SELECT` RLS (`supabase_schema.sql:1406`, `20261015000001:156-157`):** Exposes all platform users' `full_name`, `phone`, and `avatar_url` to any authenticated account.

### `P1` — Security, Domain & Reliability
5. **Hardcoded Vercel URL (`lib/auth/invitations.ts:3`, `tests/unit/invitation-url.test.ts:34-64`):** `PRODUCTION_APP_URL = "https://gym-saas-v2.vercel.app"` will emit wrong links if `NEXT_PUBLIC_APP_URL` is unset or misconfigured.
6. **Reset-Password Redirect Collision (`app/reset-password/page.tsx:128-130`, `lib/supabase/middleware.ts:138-142`):** Pushing `/login?notice=password_updated` while authenticated triggers middleware redirect to `/select-workspace`, hiding the confirmation banner.
7. **Developer Error Leaks & `signInWithPassword`-First in Signup (`lib/actions/auth.ts:39-46,63,82`):** Exposes Supabase Dashboard instructions to public users and logs into existing accounts before `signUp`.
8. **Password Policy Mismatch (`auth.ts:14` vs `reset-password/page.tsx:36,94-108`):** Signup accepts 6+ chars (no number/uppercase); Reset requires 8+ chars + number + uppercase (`hasMinLength` UI check omits `.trim()`).
9. **Trial/Tier & `pilotCode` Drift (`auth.ts:96` vs `onboarding.ts:13,75,84`):** Signup creates `'starter'` (14d default), Onboarding tries `'pro'` (60d) and drops `pilotCode`.
10. **Unnecessary Workspace Selector Exposure (`middleware.ts:140`, `shell-controls.tsx:413`, `app/[gymId]/layout.tsx:26`, `dashboard/error.tsx:39`, `portal/[gymId]/layout.tsx:42,99`):** Single-workspace users are routed through or shown `"Switch Workspace"` / `/select-workspace`.
11. **`invitations.phone` Dropped (`lib/actions/invitations.ts:93-104`)** & **Archived/Missing `branches.phone` in `guard.ts:108,110,227-237`** (synthetic `default-${gymId}` non-UUID fallback).
12. **Stale `gymapra_last_gym_id` Cookie (`auth.ts:188-192`, `app/page.tsx:104-110`):** Not cleared on `logoutAction`; `HomePage` redirects blindly without verifying membership.
13. **Multi-Gym Portal `.single()` Crash (`app/portal/[gymId]/{dashboard,attendance,payments}/page.tsx`):** Missing `gym_id` filter on `members` `.single()` queries (unlike `portal/[gymId]/layout.tsx:33-39`).

---

## 5. Proposed Functions to Retain, Modify, or Consolidate

| Symbol / Route | Decision | Evidence & Rationale |
| :--- | :--- | :--- |
| `proxy.ts`, `updateSession`, `getCachedUser`, `app/auth/callback/route.ts`, `isSafeInternalRedirect`, `resolvePostLoginRedirect` | **Retain & Refine** | Clean `@supabase/ssr` `getClaims()` + PKCE flow; only update `middleware.ts:140` away from `/select-workspace` and `callback` fallback. |
| `completeOnboardingAction` (`lib/actions/onboarding.ts`) | **Modify / Simplify** | Remove direct RLS table writes (`L50-132`); call hardened `create_owner_account` RPC directly with `branchName`. |
| `signupOwnerAction`, `loginAction`, `logoutAction` (`lib/actions/auth.ts`) | **Modify** | Remove dev error text (`L63,82`), enforce 8+ char/number/uppercase parity, add `emailRedirectTo`, remove `signInWithPassword`-first in signup, clear `gymapra_last_gym_id` in `logoutAction`, change fallback redirect from `/select-workspace` to `/app`. |
| `getAppBaseUrl` / `PRODUCTION_APP_URL` (`lib/auth/invitations.ts:3`) | **Modify** | Update `PRODUCTION_APP_URL` to `"https://gymapra.com"` and update `tests/unit/invitation-url.test.ts`. |
| `getCachedGymAuthContext` (`lib/auth/guard.ts`) | **Modify** | Fail **closed** (`branchIds = []`) when `user_branch_access` is empty (`L251-256`); join `accounts` inside `gyms` select to drop sequential query (`L174-183`); remove synthetic `default-${gymId}` non-UUID fallback. |
| `acceptStaffInvitationAction` & `acceptMemberClaimAction` (`lib/actions/invitations.ts:438-504`) + `StaffAcceptanceClient` / `MemberClaimClient` | **Consolidate** | Both wrap `accept_invitation` and duplicate client `signUp` -> `signInWithPassword` -> `profiles.upsert`. Merge into shared invite-acceptance helper and remove duplicate client `profiles.upsert` (`client.tsx:72-78`). |
| `/select-workspace` (`app/select-workspace/page.tsx`) & `"Switch Workspace"` links (`shell-controls.tsx:413`, `dashboard/error.tsx:39`) | **Remove UI / Convert** | Remove `"Switch Workspace"` UI links from `AccountPanelContent` and `DashboardError`; redirect `/select-workspace` and `/dashboard`/`/app`/`/home` via `resolvePostLoginRedirect` (only rendering a selector if a user genuinely holds multiple gyms/portals, or dropping selector UI per single-workspace boundary). |
| `requireGymAccess`, `getCurrentUser` (`guard.ts:318-329`), `inviteStaffAction` (`invitations.ts:128`), `getCachedBranchContext` (`branch-context.ts:101`), `_v2` SQL wrappers | **Remove (Verify 0 Callers First)** | Confirmed 0 callers across `v2/` app code and tests via grep; removing reduces dead surface area. |

---

## 6. Password Recovery & Production Domain (`https://gymapra.com`) Changes

- **Keep Supabase Auth + Resend SMTP (No Resend SDK):** `forgot-password/page.tsx:23` uses `supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` })`, which dynamically resolves `https://gymapra.com/auth/callback?next=/reset-password`.
- **Required Code Updates:**
  1. `lib/auth/invitations.ts:3`: Change `PRODUCTION_APP_URL` from `"https://gym-saas-v2.vercel.app"` to `"https://gymapra.com"` (and set `NEXT_PUBLIC_APP_URL=https://gymapra.com` in Vercel).
  2. `app/reset-password/page.tsx:128-130`: `await supabase.auth.signOut()` before `router.push("/login?notice=password_updated")` (or route directly to `resolvePostLoginRedirect` if keeping user signed in) so `middleware.ts:138-142` does not intercept `/login` and swallow the success notice.
  3. `app/reset-password/page.tsx:36`: Align `hasMinLength` UI indicator with `password.trim().length >= 8`.
  4. `lib/actions/auth.ts:51`: Add `emailRedirectTo: `${getAppBaseUrl()}/auth/callback`` to `signUp({ options })` for future email verification compatibility.

---

## 7. Recommended SQL & Application Implementation Sequence

1. **Step 1 — Supabase SQL Migration (Deployed DB Verified):**
   - Harden `create_owner_account` (accept `p_branch_name`, safely repair/complete orphan `accounts` rows with 0 gyms, standardize trial tier).
   - Harden `accept_invitation` (enforce `lower(v_user_email) = lower(v_inv.email)` for staff, `FOR UPDATE`, `AND user_id IS NULL` for member claims, protect existing `owner` role / `suspended` staff).
   - Fix `profiles` `SELECT` RLS (own profile or same-gym staff/member only) and drop unused `_v2` wrappers.
2. **Step 2 — Domain, Middleware & Guard Fixes:**
   - Update `PRODUCTION_APP_URL` to `https://gymapra.com` (`invitations.ts`).
   - Fix `guard.ts` fail-closed empty `user_branch_access`, remove `default-${gymId}` fallback, and join `accounts` in `gyms` query.
   - Update `middleware.ts`, `auth.ts`, `app/page.tsx`, `shell-controls.tsx`, and `dashboard/error.tsx` to remove unnecessary `/select-workspace` UI exposure and clear `gymapra_last_gym_id` on logout.
3. **Step 3 — Onboarding, Signup, Recovery & Invite Consolidation:**
   - Simplify `completeOnboardingAction` to call `create_owner_account` RPC only.
   - Clean `signupOwnerAction` errors, unify 8+ char/number/uppercase password validation, and add `emailRedirectTo`.
   - Fix `/reset-password` post-update sign-out/redirect flow.
   - Persist `invitations.phone` in `createStaffInvitationAction` and consolidate client/server invite acceptance.
4. **Step 4 — Verification & Test Suite Updates:**
   - Update `invitation-url.test.ts` & `auth-recovery-and-redirects.test.ts` for `https://gymapra.com` and updated redirects, then run full unit, integration (isolated DB), and E2E suites.

---

## 8. Acceptance Criteria & Required Tests

- **Owner Signup & Onboarding:** `/signup` creates user + profile + account + gym + Main Branch + active owner role -> lands on `/app/[gymId]/dashboard`; interrupted/0-gym account completes `/onboarding` without loop.
- **Email Verification Compatibility:** With Confirm Email ON, `signUp` returns friendly "Check your email" UX (no dev instructions); clicking confirmation link hits `/auth/callback` and routes to dashboard.
- **Login, Logout & Workspace Boundary:** Single-gym owner/staff lands directly on `/app/[gymId]/dashboard` with no workspace selector UI; `logoutAction` clears session + `gymapra_last_gym_id`; `HomePage` never trusts stale cookie blindly.
- **Password Recovery:** `/forgot-password` -> Resend email -> `https://gymapra.com/auth/callback?next=/reset-password` -> `/reset-password` updates password and displays `/login?notice=password_updated` cleanly.
- **Staff Invites & Security:** Valid staff invite assigns exact `role` & `branch_ids`; wrong-email session, expired/revoked/replayed/concurrent invites, and owner-demotion attempts fail cleanly; `staff` with 0 `user_branch_access` rows fails closed; Gym A user gets 0 Gym B `profiles`/`gyms`.
- **Tests to Update/Add:** Update `tests/unit/invitation-url.test.ts`, `tests/unit/auth-recovery-and-redirects.test.ts`, `tests/e2e/cross-tenant-security.spec.ts` (if redirect target changes from `/select-workspace`), and add isolated-DB integration tests for `accept_invitation` email/concurrency/owner-protection and `create_owner_account` orphan repair.

---

## 9. Decisions Requiring Owner Approval

1. **Mandatory Email Verification at Launch:** Enable Supabase "Confirm email" now (via Resend SMTP) or keep instant login at `/signup` for Pune gym onboarding and enable confirmation later?
2. **Trial Tier & Duration Standard:** Standardize `create_owner_account` on **14-day `starter`** (matching landing/signup copy) or **60-day `pro` pilot** (matching `onboarding.ts` & `trial.ts`)?
3. **Password Reset Post-Update UX:** Sign the user out so `/login?notice=password_updated` renders cleanly, or keep them signed in and redirect straight to their gym dashboard?
4. **Multi-Workspace Edge Case:** Completely remove `/select-workspace` (assuming 1 gym per account/staff for now) or keep `/select-workspace` as a hidden server-only fallback solely when `totalDestinations > 1` while removing all `"Switch Workspace"` UI links for single-gym users?
5. **Member Invite Identity Check:** Enforce strict email match on **staff** invites while allowing phone/token claim (`user_id IS NULL`) for **member** invites without an email on file?

---

## 10. Remaining Unknowns

1. Exact deployed definitions of `create_owner_account`, `accept_invitation`, `verify_invitation_token`, `profiles` RLS, and `gyms` `INSERT` RLS in the live Supabase project (`v2/gymapra_live_schema.sql` is 0 bytes).
2. Whether `NEXT_PUBLIC_APP_URL=https://gymapra.com` is already set in Vercel Production environment variables.
3. Whether Supabase Auth "Confirm email" is currently enabled or disabled in the production Supabase project.
