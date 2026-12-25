# GymApra V2 — Module 01: Authentication & Onboarding Investigation

**Repository:** `c:\Users\Arc\.gemini\antigravity\scratch\Gym-Saas\v2`  
**Branch Inspected:** `ui/prelaunch-refinement` (`HEAD` `06fdd44`)  
**Working Tree Note:** Contains prior sprint UI modifications, untracked audit/status Markdown files, and `gymapra_live_schema.sql`. **Strictly read-only investigation:** zero source, SQL, config, or database changes made.

---

## A. Current System Overview

GymApra V2 authenticates users with **Supabase Auth (Email + Password)** via `@supabase/ssr` cookie sessions across three route surfaces:
1. **Public & Auth Routes:** `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/callback`, `/invite/staff/[token]`, `/invite/member/[token]`.
2. **Workspace Routing & Onboarding:** `/select-workspace`, `/onboarding`, and three identical redirect entrypoints (`/dashboard`, `/app`, `/home`).
3. **Protected Multi-Tenant App & Member Portal:** `/app/[gymId]/*` (staff/owner workspace) and `/portal/[gymId]/*` (member portal).

**How sessions & authorization flow:**  
Next.js proxy (`v2/proxy.ts`) runs `updateSession()` (`lib/supabase/middleware.ts`), which verifies JWT claims via `supabase.auth.getClaims()` and injects an internal `x-verified-user` header. Server Components and Server Actions read that header via `getCachedUser()` (`lib/supabase/server.ts`) and resolve gym/role/branch permissions via `getAuthorizedActionContext()` (`lib/auth/guard.ts`). There are **no** `app/api/*` routes, **no** generated `Database` types, and **no** `service_role` admin clients in `v2/`.

---

## B. Frontend Inventory

| Route / File | Symbol & Type | Components & Form Fields | Validation & Actions / Client Calls | States, Redirects & Notes |
| :--- | :--- | :--- | :--- | :--- |
| `/` (`app/page.tsx`) | `HomePage` (RSC) | `LandingNavbar` (`components/landing/landing-navbar.tsx`), hero/bottom/footer CTAs (`/login`, `/signup`) | `getCachedUser()`, reads `gymapra_last_gym_id` cookie, or `resolvePostLoginRedirect()` | If `lastGymId` cookie exists, redirects directly to `/app/${lastGymId}/dashboard` without verifying membership first. |
| `/login` (`app/login/page.tsx`) | `LoginPage` / `LoginForm` (Client) | `AuthSplitLayout`; hidden `redirect`, `email`, `password` + show/hide toggle | HTML5 `required`, `type="email"`; `useActionState(loginAction)` | `isPending` spinner, `notice=password_updated` banner, `error` banner; links to `/forgot-password`, `/signup`. |
| `/signup` (`app/signup/page.tsx`) | `SignupPage` (Client) | `AuthSplitLayout`; `fullName`, `gymName`, `phone` (static `+91`), `email`, `password` + toggle | HTML5 `required`, `minLength={6}`; `useActionState(signupOwnerAction)` | `isPending` spinner, `error` banner; advertises 14-day free trial; links to `/login`. |
| `/forgot-password` (`app/forgot-password/page.tsx`) | `ForgotPasswordPage` (Client) | `AuthSplitLayout`; `email` | HTML5 `required`; browser `supabase.auth.resetPasswordForEmail(email, { redirectTo: ${origin}/auth/callback?next=/reset-password })` | `loading`, `error`, `submitted` confirmation + retry button; links to `/login`. |
| `/reset-password` (`app/reset-password/page.tsx`) | `ResetPasswordPage` / `ResetPasswordContent` (Client) | `AuthSplitLayout`; `newPassword`, `confirmPassword` + toggles | Submit checks `password.trim().length >= 8`, `/\d/`, `/[A-Z]/`, match (`:94-113`; live UI checklist at `:36` omits `.trim()`); `supabase.auth.updateUser({ password })` | `useEffect` checks `getUser()` + `onAuthStateChange("PASSWORD_RECOVERY")` with `1500ms` timeout; on success waits 2s then `router.push("/login?notice=password_updated")`. |
| `/onboarding` (`app/onboarding/page.tsx`, `onboarding-form.tsx`) | `OnboardingPage` (RSC) + `OnboardingForm` (Client) | `gymName`, `branchName` (`"Main Branch"`), `fullName`, `phone`, `pilotCode` (optional) | HTML5 `required` on first 4; `useActionState(completeOnboardingAction)` | Preloads `profiles` (`full_name`, `phone`); has `<form action={logoutAction}>`; redirects to `/login?redirect=/onboarding` if unauthenticated. |
| `/select-workspace` (`app/select-workspace/page.tsx`) | `SelectWorkspacePage` (RSC) | Workspace cards, `<form action={logoutAction}>`, `<Link href="/onboarding">` | Queries `accounts`, `gym_users`, `members` directly | Auto-redirects if exactly 1 staff gym & 0 portals (or 0 staff & 1 portal). |
| `/dashboard`, `/app`, `/home` | `DashboardPage`, `AppPage`, `HomePage` (RSCs) | None | Calls `resolvePostLoginRedirect()` -> `redirect(destination.path)` | Three identical 9-line wrapper files (`force-dynamic`). |
| `/invite/staff/[token]` (`page.tsx`, `client.tsx`) | `StaffInvitePage` (RSC) + `StaffAcceptanceClient` (Client) | `fullName`, `email` (pre-filled), `password` | `verifyInvitationTokenAction(token)` on server; client `getUser()` -> `signUp` -> `signInWithPassword` fallback -> `profiles.upsert` -> `acceptStaffInvitationAction(token)` | Unused props `gymName`, `role` (`:22-23`); redirects to `/app/${gym_id}/dashboard` or `/select-workspace`. |
| `/invite/member/[token]` (`page.tsx`, `client.tsx`) | `MemberInvitePage` (RSC) + `MemberClaimClient` (Client) | Disabled `memberPhone`, `email`, `password` | `verifyInvitationTokenAction(token)` on server; client `getUser()` -> `signUp` -> `signInWithPassword` fallback -> `profiles.upsert` -> `acceptMemberClaimAction(token)` | Duplicates `StaffAcceptanceClient` signup/profile logic; redirects to `/portal/${gymId}/dashboard`. |
| Shared Auth Layout (`components/auth/auth-split-layout.tsx`) | `AuthSplitLayout` | Desktop 50/50 split + mobile wave header | Presentational only | Used by `login`, `signup`, `forgot-password`, `reset-password` (not `onboarding`, `select-workspace`, or `invite/*`). |
| Logout & Account UI (`shell-controls.tsx`, `settings-view-client.tsx`, `app-shell.tsx`) | `AccountPanelContent`, `ProfileAccountMenu`, `MyProfileModal`, `SettingsViewClient` | `Switch Workspace` link, `Settings` links (`settings:manage`), `<form action={logoutAction}>` | `logoutAction()` | `AppShell` (`:124-128`) also writes `gymapra_last_gym_id` cookie client-side. |
| `/portal/[gymId]/*` (`app/portal/[gymId]/layout.tsx`) | `MemberPortalLayout` (RSC) | Header with `Switch Gym` + `<form action={logoutAction}>` | `getCachedUser()`, queries `members` joined `branches!inner(gym_id)` (`status = 'active'`) | Redirects unauthenticated to `/login?redirect=/portal/${gymId}/dashboard`; non-members to `/select-workspace`. |

---

## C. Backend Inventory

| File Path | Key Exports & Line Ranges | Purpose & Supabase Operations | Auth / Guard & Notes |
| :--- | :--- | :--- | :--- |
| `proxy.ts` | `proxy` (`L4-6`), `config` (`L8-12`) | Entry middleware invoking `updateSession(request)`. | Excludes static assets & `manifest.webmanifest`. |
| `lib/supabase/middleware.ts` | `updateSession` (`L4-155`) | Strips `x-verified-user`, skips prefetch/static (`L18-42`), checks `sb-*`/`auth-token` cookies (`L55-66`), runs `supabase.auth.getClaims()` (`L100`), injects `x-verified-user` (`L112-129`), redirects unauthenticated protected routes & authenticated `/login`/`/signup` (`L131-142`), sets `gymapra_last_gym_id` (`L145-152`). | **0 Postgres queries**. Note: treats `/login` & `/signup` as auth redirect pages, not `/forgot-password` or `/reset-password`. |
| `lib/supabase/server.ts` | `createClient` (`L11-34`), `getCachedUser` (`L36-82`) | `React.cache` SSR Supabase client & cached user (`x-verified-user` -> `getClaims()` -> `getUser()`). | Reads `NEXT_PUBLIC_SUPABASE_ANON_KEY || NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. |
| `lib/supabase/client.ts` | `createClient` (`L3-10`) | Browser Supabase client for forgot/reset password and invite acceptance. | Anon/publishable key only. |
| `app/auth/callback/route.ts` | `GET` (`L6-94`) | Exchanges PKCE `code` via `exchangeCodeForSession(code)` (`L46`), validates `next`/`redirect` via `isSafeInternalRedirect`, falls back to `resolvePostLoginRedirect`, copies cookies onto `NextResponse.redirect`. | Preserves recovery `?next=/reset-password` and OAuth/confirmation callbacks. |
| `lib/actions/auth.ts` | `signupOwnerAction` (`L17-126`), `loginAction` (`L133-186`), `logoutAction` (`L188-192`) | Owner signup (`signInWithPassword` -> `signUp` -> `signInWithPassword` retry -> `rpc("create_owner_account")`), login (`signInWithPassword` -> safe redirect or `resolvePostLoginRedirect`), logout (`signOut` -> `/login`). | `signupSchema` allows 6+ char passwords; exposes developer instructions on rate-limit/email-confirm errors (`L63, L82`). |
| `lib/actions/onboarding.ts` | `completeOnboardingAction` (`L16-182`) | Attempts 5 sequential RLS inserts/updates (`profiles`, `accounts`, `gyms`, `branches`, `gym_users`), catches failure and calls `rpc("create_owner_account")`, revalidates and redirects. | **Broken path (`P0`)**: `gyms` lacks `INSERT` RLS and `branches` lacks `phone`; Step B commits `accounts` before Step C fails, making RPC fallback return `gym_id: null`. |
| `lib/actions/invitations.ts` | `createStaffInvitationAction` (`L27-125`), `inviteStaffAction` (`L128-130`), `createMemberInvitationAction` (`L132-205`), `revokeInvitationAction` (`L207-234`), `toggleStaffStatusAction` (`L236-294`), `updateStaffRoleAction` (`L296-362`), `deleteStaffMemberAction` (`L364-421`), `verifyInvitationTokenAction` (`L423-436`), `acceptStaffInvitationAction` (`L438-470`), `acceptMemberClaimAction` (`L472-504`) | Staff/member invite lifecycle, role/status management, token verification (`rpc("verify_invitation_token")`), and acceptance (`rpc("accept_invitation")`). | `createStaffInvitationAction` omits `phone` on `invitations.insert` (`L93-104`); `acceptStaffInvitationAction` & `acceptMemberClaimAction` are functionally identical wrappers around `accept_invitation`. |
| `lib/auth/guard.ts` | `getCachedGymAuthContext` (`L77-288`), `getAuthorizedActionContext` (`L290-312`), `requireGymAccess` (`L318-322`), `getCurrentUser` (`L327-329`) | Resolves user + 5 parallel queries (`gyms`, `gym_users`, `branches`, `profiles`, `accounts`) + optional sequential `accounts` lookup (`L174-183`), checks capability & branch access. | **Fails open** (`L251-256`) to all active branches if non-owner has 0 `user_branch_access` rows; auto-creates `Main Branch` or non-UUID `default-${gymId}` fallback (`L207-237`). |
| `lib/auth/redirect.ts` | `isSafeInternalRedirect` (`L14-26`), `resolvePostLoginRedirect` (`L36-173`) | Validates internal paths; queries `accounts`, `gym_users`, `members` in parallel to pick `/app/[gymId]/dashboard`, `/portal/[gymId]/dashboard`, `/select-workspace`, or `/onboarding`. | Solid server-side persona router. |
| `lib/auth/invitations.ts` | `PRODUCTION_APP_URL` (`L3`), `getAppBaseUrl` (`L16-35`), `generateInvitationToken` (`L37-41`), `hashToken` (`L43-45`), `buildInvitationLinks` (`L47-87`) | Generates 32-byte random token + SHA-256 hash; builds invite, WhatsApp, and Gmail URLs. | Hardcodes `PRODUCTION_APP_URL = "https://gym-saas-v2.vercel.app"` (`L3`). |
| `lib/auth/trial.ts` | `DEFAULT_TRIAL_DAYS` (`L1`), `evaluateAccountAccess` (`L16-30`), `evaluatePilotStatus` (`L32-63`) | Evaluates pilot/trial remaining days. | `evaluateAccountAccess` always returns `allowed: true` (hard lockout disabled). |
| `lib/auth/roles.ts` | `StaffRole`, `ROLE_HIERARCHY`, `isRoleAtLeast`, `canAssignRole`, `canDemoteOrRemoveOwner` (`L1-51`) | Role hierarchy (`owner:50, partner:40, manager:30, staff:20, trainer:10`) & sole-owner guard. | Pure helper. |
| `lib/auth/capabilities.ts` | `Capability`, `ROLE_CAPABILITIES`, `hasCapability` (`L3-88`) | Maps 17 capabilities across the 5 staff roles. | Note: `manager` lacks `financial:view` despite having `payments:manage`, `expenses:manage`, `reports:view`. |
| `lib/auth/branch-context.ts` | `resolveBranchContext` (`L14-95`), `getCachedBranchContext` (`L101-116`) | Pure branch filter selector (`all` vs single branch). | `getCachedBranchContext` is never called by pages. |

---

## D. Supabase Connections

### 1. Tables Connected by Auth & Onboarding
- **`auth.users`**: Managed by Supabase Auth (`signUp`, `signInWithPassword`, `signOut`, `resetPasswordForEmail`, `updateUser`, `exchangeCodeForSession`, `getClaims`, `getUser`). **No** `handle_new_user` or `auth.users` triggers exist in local SQL files.
- **`public.profiles`**: Upserted in `create_owner_account`, `completeOnboardingAction`, `StaffAcceptanceClient`, `MemberClaimClient`, `acceptStaffInvitationAction`, `acceptMemberClaimAction`; read in `OnboardingPage`, `guard.ts`, `attendance/page.tsx`, `payments/page.tsx`.
- **`public.accounts`**: Read/created in `create_owner_account`, `completeOnboardingAction`, `guard.ts`, `redirect.ts`, `select-workspace/page.tsx`.
- **`public.gyms`**: Created in `create_owner_account` (direct `INSERT` in `completeOnboardingAction` lacks an `INSERT` RLS policy in `supabase_schema.sql:1276-1288`); read in `guard.ts`, `redirect.ts`, `select-workspace`, `invitations.ts`.
- **`public.branches`**: Created in `create_owner_account` (`name = 'Main Branch'`, no `phone`); direct `INSERT` in `completeOnboardingAction` fails on non-existent `phone` column (`supabase_schema.sql:448-458`); read in `guard.ts`, `invitations.ts`.
- **`public.gym_users`**: Created in `create_owner_account` (`owner`, `active`) and `accept_invitation`; read/updated/deleted in `guard.ts`, `redirect.ts`, `select-workspace`, `invitations.ts`.
- **`public.user_branch_access`**: Populated in `accept_invitation` for staff (`v_inv.branch_ids`); read in `guard.ts` and `staff/page.tsx`. Owners rely on role bypass (`has_branch_access`).
- **`public.invitations`**: Inserted/revoked in `invitations.ts` & `quickEnrollMemberAction`; verified/accepted via `verify_invitation_token` & `accept_invitation`.
- **`public.members`**: Linked (`user_id`) by `accept_invitation` when `role = 'member'`; read in `redirect.ts`, `select-workspace/page.tsx`, `app/portal/[gymId]/layout.tsx`.

### 2. Database Functions Classification (Repo SQL: `supabase_schema.sql` & `master_schema.sql`)

| Classification | Database Function | Details |
| :--- | :--- | :--- |
| **Directly Called via `.rpc()`** | `create_owner_account(p_name, p_gym_name, p_phone)` | Called by `signupOwnerAction` (`auth.ts:96`) and `completeOnboardingAction` fallback (`onboarding.ts:137`). |
| **Directly Called via `.rpc()`** | `verify_invitation_token(p_token_hash)` | Called by `verifyInvitationTokenAction` (`invitations.ts:427`). |
| **Directly Called via `.rpc()`** | `accept_invitation(p_token_hash)` | Called by `acceptStaffInvitationAction` (`invitations.ts:461`) and `acceptMemberClaimAction` (`invitations.ts:495`). |
| **Used by RLS Policies (`SECURITY DEFINER`)** | `is_gym_staff(p_gym_id, p_user_id)`, `is_gym_owner(p_gym_id, p_user_id)`, `has_branch_access(p_branch_id, p_user_id)`, `is_member_owner(p_member_id, p_user_id)`, `get_member_branch_id(p_member_id)` | Used across `gyms`, `branches`, `gym_users`, `user_branch_access`, `invitations`, `notices`, `members`, `membership_plans`, `memberships`, `payments`, `attendance`, `expenses` RLS policies. |
| **Unused / Compatibility Wrappers** | `create_owner_account_v2`, `verify_invitation_token_v2`, `accept_staff_invitation_v2`, `accept_member_claim_v2` | Defined in `supabase_schema.sql` (`:123-139, 211-218, 401-406`) and `master_schema.sql` (`:392-405, 527-540`), delegating to the v1 functions; **0 callers** in `v2/`. |

---

## E. Current Workflow Maps (Actual vs. Intended)

1. **Owner Signup (Actual):** User submits `/signup` -> `SignupPage` -> `signupOwnerAction` (`lib/actions/auth.ts`) -> `signInWithPassword` -> `signUp` -> `signInWithPassword` retry -> `rpc("create_owner_account")` -> inserts `profiles`, `accounts` (`'starter'`, default trial), `gyms`, `branches` (`'Main Branch'`), `gym_users` (`'owner'`) -> `redirect("/app/${gymId}/dashboard")`. *(Intended match is close, except `starter`/default trial vs 60d pilot messaging, `signInWithPassword`-first check, and raw developer error messages.)*
2. **Owner Login (Actual):** User submits `/login` -> `LoginForm` -> `loginAction` -> `signInWithPassword` -> if safe internal `redirect` param, `redirect(redirectParam)`; else `resolvePostLoginRedirect` (`accounts` + `gym_users` + `members`) -> `redirect` to `/app/[gymId]/dashboard`, `/portal/[gymId]/dashboard`, `/select-workspace`, or `/onboarding`.
3. **Owner Onboarding (Actual — Broken):** Authenticated 0-workspace user on `/onboarding` -> `OnboardingForm` -> `completeOnboardingAction` -> `profiles.upsert` -> `accounts.insert` (`'pro'`, 60d) -> `gyms.insert` (**fails RLS**) -> catch runs `rpc("create_owner_account")` -> RPC sees existing `accounts` row and returns `gym_id: null` -> redirects `/dashboard` -> `resolvePostLoginRedirect` -> **infinite loop back to `/onboarding`**. *(Intended: single atomic RPC initializing workspace cleanly.)*
4. **Profile Creation (Actual):** Handled inline inside `create_owner_account`, `completeOnboardingAction`, `StaffAcceptanceClient`, `MemberClaimClient`, and `accept*Action` (no `auth.users` trigger).
5. **Business Account, Gym, Main Branch & Trial Initialization (Actual):** Dual inconsistent paths: `signupOwnerAction` via `create_owner_account` (`'starter'`, DB default `trial_ends_at`, `'Main Branch'`) vs `completeOnboardingAction` (`'pro'`, 60 days, custom `branchName`, `pilotCode` discarded).
6. **Staff Invitation Acceptance (Actual):** Staff opens `/invite/staff/[token]` -> `StaffInvitePage` calls `verifyInvitationTokenAction` (`rpc("verify_invitation_token")`) -> user submits `StaffAcceptanceClient` -> client `getUser()` -> if none, `signUp()` + `signInWithPassword()` -> client `profiles.upsert()` -> `acceptStaffInvitationAction(token)` -> server `profiles.upsert()` -> `rpc("accept_invitation")` -> upserts `gym_users` & `user_branch_access`, marks invite `'accepted'` -> `router.push("/app/${gym_id}/dashboard")`.
7. **Role & Branch Assignment (Actual):** Initial assignment via `createStaffInvitationAction` -> `invitations.branch_ids` -> applied by `accept_invitation`. Later role changes via `updateStaffRoleAction`; later branch access edits are **unsupported**.
8. **Workspace Selection (Actual):** Navigating to `/select-workspace` (or `/dashboard`, `/app`, `/home`) -> queries `accounts`, `gym_users`, `members` -> bypasses UI if exactly 1 destination; otherwise renders staff & portal workspace cards. Note: `/` (`HomePage`) bypasses this via `gymapra_last_gym_id` cookie (`app/page.tsx:105-107`).
9. **Forgot Password (Actual):** User submits `/forgot-password` -> browser `supabase.auth.resetPasswordForEmail(email, { redirectTo: ${window.location.origin}/auth/callback?next=/reset-password })` -> Supabase sends email -> shows confirmation UI.
10. **Password Reset (Actual):** User clicks email link -> `GET /auth/callback?code=...&next=/reset-password` -> `exchangeCodeForSession(code)` -> sets auth cookies -> redirects `/reset-password` -> `ResetPasswordContent` verifies `getUser()` / `PASSWORD_RECOVERY` -> user submits -> `supabase.auth.updateUser({ password })` -> redirects `/login?notice=password_updated` *(user remains signed in unless `middleware` catches `/login` and bounces to `/select-workspace`!)*.
11. **Session Refresh (Actual):** Request hits `proxy.ts` -> `updateSession` (`lib/supabase/middleware.ts`) -> `getClaims()` refreshes/validates JWT and sets `x-verified-user` + cookies.
12. **Logout (Actual):** User clicks Sign Out form (`shell-controls.tsx`, `settings-view-client.tsx`, `onboarding/page.tsx`, `select-workspace/page.tsx`, `portal/layout.tsx`) -> `logoutAction()` -> `supabase.auth.signOut()` -> `redirect("/login")`. *(Leaves `gymapra_last_gym_id` cookie behind.)*
13. **Existing Member Authentication (Actual):** Member opens `/invite/member/[token]` -> `MemberInvitePage` (`verifyInvitationTokenAction`) -> `MemberClaimClient` -> client `signUp`/`signInWithPassword` -> `profiles.upsert` -> `acceptMemberClaimAction` -> `rpc("accept_invitation")` sets `members.user_id` -> `/portal/[gymId]/dashboard` protected by `MemberPortalLayout`.

---

## F. Problem Register

### `P0` — Critical Release Blockers
1. **Broken Onboarding Halfway Failure & Infinite Redirect Loop**
   - *Evidence:* `lib/actions/onboarding.ts:50-182`, `supabase_schema.sql:169-178,448-458,1276-1288`, `lib/auth/redirect.ts:172`.
   - *Cause:* `completeOnboardingAction` writes `accounts` then fails on `gyms` (`INSERT` RLS missing) / `branches.phone` (missing column); fallback `create_owner_account` sees existing `accounts` row and returns `gym_id: null` with no error, trapping users in `/onboarding` ↔ `/dashboard`.
2. **Invitation Acceptance Lacks Recipient Email Check, Row Locking & Safe Conflict Guards**
   - *Evidence:* `supabase_schema.sql:48-117` (`accept_invitation`), `app/invite/staff/[token]/client.tsx:40-85`, `app/invite/member/[token]/client.tsx:38-85`.
   - *Cause:* `accept_invitation` fetches `v_user_email` (`:64`) but never compares it to `v_inv.email`; any signed-in user can claim a staff invite; `SELECT ... FROM invitations` lacks `FOR UPDATE`; `ON CONFLICT (gym_id, user_id) DO UPDATE` can demote an existing owner or reactivate a suspended staff row; member claim omits `AND user_id IS NULL`, permitting account overwrite.
3. **`guard.ts` Fails Open When `user_branch_access` Has 0 Rows**
   - *Evidence:* `lib/auth/guard.ts:251-256`.
   - *Cause:* If a non-owner `gym_users` record has 0 `user_branch_access` rows (or all assigned branches are archived), Next.js server actions/pages grant access to **all active branches** in the gym (contradicting RLS `has_branch_access`).
4. **Global Authenticated `profiles` Read Exposure**
   - *Evidence:* `supabase_schema.sql:1406`, `20261015000001:156-157`.
   - *Cause:* Any authenticated user (including staff or portal member of Gym A) can read `profiles` (`full_name`, `phone`, `avatar_url`) across all gyms.

### `P1` — Required Security & Reliability Corrections
5. **Hardcoded Vercel Fallback URL in Invitation Links (`invitations.ts:3,16-35`)**: `PRODUCTION_APP_URL = "https://gym-saas-v2.vercel.app"` will leak wrong domain links on Hostinger custom domain if `NEXT_PUBLIC_APP_URL` is unset or misconfigured.
6. **Reset-Password Post-Update Session Conflict (`app/reset-password/page.tsx:128-130`, `lib/supabase/middleware.ts:138-142`)**: After `updateUser({ password })`, the user has an active session and is pushed to `/login?notice=password_updated`; `middleware.ts` intercepts authenticated `/login` requests and redirects to `/select-workspace`, skipping the `"password_updated"` notice (or leaving confusion if they expected to log in).
7. **Developer-Facing Error Leaks in `signupOwnerAction` (`lib/actions/auth.ts:63,82`)**: Exposes Supabase Dashboard instructions (`"disable 'Confirm email' in Supabase Dashboard..."`) to public signup users.
8. **`signupOwnerAction` `signInWithPassword`-Before-`signUp` (`lib/actions/auth.ts:39-46`)**: Attempts sign-in first; if an existing account matches, proceeds straight into `create_owner_account` without warning the user they already have an account.
9. **Password Policy Mismatch (`auth.ts:14` vs `reset-password/page.tsx:95-108`)**: Signup allows 6-character passwords without numbers/uppercase; Reset Password requires 8+ chars + number + uppercase (`hasMinLength` checklist at `:36` also doesn't `.trim()` while submit `:94` does).
10. **Signup vs. Onboarding Trial/Tier & `pilotCode` Inconsistency (`auth.ts:96` vs `onboarding.ts:13,75,84`)**: `create_owner_account` sets `'starter'` (14d default), `completeOnboardingAction` attempts `'pro'` (60d) and silently discards `pilotCode`.
11. **`invitations.phone` Omitted on Staff Invite Insert (`lib/actions/invitations.ts:93-104`)**: Accepts `phone` and builds `wa.invite` email, but drops `phone` from `.insert(...)`.
12. **`branches.phone` / Archived Branch Guard Mismatch (`guard.ts:108,110,209-237`)**: `guard.ts` filters `.eq("is_active", true)` and drops `phone`; synthetic `default-${gymId}` fallback is not a UUID and fails UUID Zod checks.
13. **Multi-Gym Portal `.single()` Crashes (`app/portal/[gymId]/dashboard/page.tsx`, `attendance/page.tsx`, `payments/page.tsx`)**: Query `members` by `user_id` without `gym_id` filter (note `app/portal/[gymId]/layout.tsx:33-39` DOES filter `branches.gym_id`, unlike child pages).
14. **Stale `gymapra_last_gym_id` Cookie on Logout & Landing (`auth.ts:188-192`, `app/page.tsx:104-110`)**: `logoutAction` does not clear `gymapra_last_gym_id`; `HomePage` trusts it without server check, causing a bounce through `GymLayout` if access was revoked.
15. **Staff Post-Invite Branch Editing & Resend Missing (`staff/client.tsx:1020`, `invitations.ts`)**: No action updates `user_branch_access` or rotates/resends pending invites.

### `P2` — Performance, Maintainability & Usability Improvements
16. **Duplicate Redirector Pages & Client Invite Logic**: `/dashboard`, `/app`, `/home` are identical; `StaffAcceptanceClient` and `MemberClaimClient` duplicate client `signUp` -> `signInWithPassword` -> `profiles.upsert`; `acceptStaffInvitationAction` and `acceptMemberClaimAction` duplicate server logic.
17. **Duplicate `profiles.upsert` on Invite Acceptance**: Client `client.tsx:72-78` AND server `invitations.ts:453-458` both upsert `profiles` sequentially on every invite accept.
18. **Unused `_v2` SQL Wrappers & Unwired `getCachedBranchContext` (`branch-context.ts:101`)**.
19. **`manager` Capability Gap (`capabilities.ts`)**: `manager` holds `reports:view`, `payments:manage`, `expenses:manage`, yet lacks `financial:view`.

### `P3` — Optional Future Enhancements
20. **Hard Trial Lockout (`lib/auth/trial.ts:16-30`)**: Currently `evaluateAccountAccess` always returns `allowed: true`; billing enforcement is deferred.
21. **Email Verification Enforcement**: Currently optional/disabled in local flow; compatible once `signupOwnerAction` removes dev error strings and uses `/auth/callback`.

---

## G. Code Simplification

| Candidate | Why It Exists | Safe to Consolidate / Remove? | Impact & Risk |
| :--- | :--- | :--- | :--- |
| `completeOnboardingAction` direct SQL (`onboarding.ts:50-132`) | Workaround attempting client-side inserts before RPC fallback | **Remove direct inserts; call hardened `create_owner_account` RPC only** | Fixes `WF-01` infinite loop & removes 4 failing queries; zero risk once RPC accepts `p_branch_name`. |
| `/dashboard`, `/app`, `/home` (`app/*/page.tsx`) | Legacy post-login entry aliases | **Retain routes for bookmark compatibility** or collapse via `next.config.ts` redirects | Removing without redirects breaks old links. |
| `acceptStaffInvitationAction` & `acceptMemberClaimAction` + client `profiles.upsert` | Separate handlers for staff vs member invite | **Consolidate** client signup+claim helper & keep one server `acceptInvitationAction`; remove duplicate client `profiles.upsert` | Removes ~80 duplicated lines & 1 redundant DB write per invite. |
| `requireGymAccess`, `getCurrentUser` (`guard.ts:318-329`), `inviteStaffAction` (`invitations.ts:128`) | Legacy aliases | **Remove after verifying no external callers** | Cleaner auth API surface. |
| `_v2` SQL wrappers (`create_owner_account_v2`, `verify_invitation_token_v2`, `accept_*_v2`) | Migration compatibility | **0 app callers; drop in clean SQL migration** (pending deployed DB check) | Reduces SQL surface area. |

---

## H. Performance Improvements

1. **`guard.ts` Sequential Query & Action Overhead (`guard.ts:77-183`):** Every RSC render & every Server Action runs 5 parallel queries + 1 sequential `accounts` query for non-owners (`L174-183`). Combining gym+account into a single joined `gyms(..., accounts(...))` select eliminates the sequential round-trip for all staff/managers/trainers.
2. **Landing Page Unvalidated Cookie Redirect (`app/page.tsx:104-110`):** `HomePage` redirects to `/app/${lastGymId}/dashboard` solely from a cookie; if stale, `GymLayout` runs 5–6 guard queries only to bounce to `/select-workspace`. Validate via `resolvePostLoginRedirect` or clear `gymapra_last_gym_id` in `logoutAction`.
3. **Reset-Password 1500ms Timeout (`app/reset-password/page.tsx:67-75`):** Since `/auth/callback` already exchanges PKCE `code` server-side before redirecting to `/reset-password`, `getUser()` already resolves immediately; wait only if URL hash/code exists.
4. **Unused `getCachedBranchContext` (`branch-context.ts:101`)**: Negligible CPU impact (pure function), optional cleanup.

---

## I. Domain & Resend Integration Readiness

- **Is a Resend SDK required?** **No.** Password recovery uses `supabase.auth.resetPasswordForEmail()` (`app/forgot-password/page.tsx:23`), and future email verification uses `supabase.auth.signUp()`. Configuring **Resend as Supabase's Custom SMTP provider** in the Supabase Dashboard handles both without adding a `resend` npm package or server email route.
- **Files Requiring Updates:**
  - [lib/auth/invitations.ts](file:///c:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/lib/auth/invitations.ts#L3): Replace/remove hardcoded `PRODUCTION_APP_URL = "https://gym-saas-v2.vercel.app"` and require/configure `NEXT_PUBLIC_APP_URL=https://<your-hostinger-domain>` in Vercel Production environment variables.
  - [lib/actions/auth.ts](file:///c:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/lib/actions/auth.ts#L60-L85): Replace developer `"disable 'Confirm email'"` messages with clean end-user copy; pass `emailRedirectTo: ${appBaseUrl}/auth/callback` in `signUp({ options })` if email confirmation is enabled later.
  - [app/reset-password/page.tsx](file:///c:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/app/reset-password/page.tsx#L128-L130): Either redirect straight to `resolvePostLoginRedirect` (already authenticated) or `await supabase.auth.signOut()` before pushing `/login?notice=password_updated` so middleware doesn't swallow the notice.
- **Callbacks to Retain:** Retain [app/auth/callback/route.ts](file:///c:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/app/auth/callback/route.ts) (handles PKCE `code` exchange for recovery, email confirmation, and future OAuth).
- **External Config Required (Vercel, Hostinger, Supabase, Resend):**
  1. **Hostinger DNS:** Point custom domain `A`/`CNAME` to Vercel, plus add Resend SPF, DKIM, and DMARC TXT records on a sending subdomain (e.g., `auth.yourdomain.com`).
  2. **Vercel Env Vars:** Set `NEXT_PUBLIC_APP_URL=https://yourdomain.com` (and `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
  3. **Supabase Auth URL Config:** Set **Site URL** = `https://yourdomain.com`; **Redirect URLs** = `https://yourdomain.com/auth/callback`, `https://yourdomain.com/reset-password`, `https://*-yourteam.vercel.app/auth/callback` (if preview needed), `http://localhost:3000/auth/callback`, `http://localhost:3001/auth/callback`.
  4. **Supabase Custom SMTP:** Host `smtp.resend.com`, port `465` (or `587`), user `resend`, password `<Resend API Key>`, sender `noreply@auth.yourdomain.com`.

---

## J. Recommended Refinement Plan

| Action | Category | Proposed Change |
| :--- | :--- | :--- |
| **Retain** | Backend / Frontend | `proxy.ts`, `middleware.ts` `getClaims()` + `x-verified-user`, `auth/callback/route.ts`, `resolvePostLoginRedirect`, `MemberPortalLayout` boundary, `AuthSplitLayout`, `Roles` & `Capabilities` architecture. |
| **Correct** | Supabase DB | Update `accept_invitation` (email check for staff, `FOR UPDATE`, `AND user_id IS NULL` for member claims, protect `owner` role from downgrade); harden `create_owner_account` (accept `p_branch_name`, handle orphan `accounts`, unify trial tier); fix `profiles` global `SELECT` RLS. |
| **Correct** | Backend | Simplify `completeOnboardingAction` to call `create_owner_account` RPC; fix `guard.ts` fail-closed empty `user_branch_access`; clear `gymapra_last_gym_id` in `logoutAction`; update `PRODUCTION_APP_URL` / `NEXT_PUBLIC_APP_URL`; clean `signupOwnerAction` errors & password rules; persist `invitations.phone`. |
| **Correct** | Frontend | Fix `/reset-password` post-update signout/redirect & `.trim()` checklist parity; validate `lastGymId` safely on `/`. |
| **Simplify** | Backend / Frontend | Merge duplicate client/server invite acceptance & remove redundant client `profiles.upsert`; join `accounts` inside `guard.ts` `gyms` query. |
| **Remove (After Approval)** | SQL / Code | Unused `_v2` SQL wrappers, unused aliases (`requireGymAccess`, `getCurrentUser`, `inviteStaffAction`), unused props in `StaffAcceptanceClient`, unused `getCachedBranchContext`. |
| **Add** | Backend / UI | `updateStaffBranchAccessAction` + invite resend/link-rotation; `emailRedirectTo` option in `signUp` for future verification. |
| **Postpone** | Product / Portal | Google OAuth, native mobile auth, hard trial lockouts (`trial.ts`), and member portal expansion. |

---

## K. Acceptance Criteria & Verification (Proposed Tests)

1. **Owner Signup:** Valid `/signup` creates `auth.users` + `profiles` + `accounts` + `gyms` + `'Main Branch'` + `gym_users` (`owner`) in one flow and lands on `/app/[gymId]/dashboard`.
2. **Interrupted Onboarding:** User with `0` gyms (or orphaned `accounts` row) completes `/onboarding` cleanly without loop and lands on `/app/[gymId]/dashboard`.
3. **Login & Logout:** Multi-gym owner sees `/select-workspace`; single-gym user bypasses it; `logoutAction` clears session + `gymapra_last_gym_id` cookie.
4. **Password Recovery:** `/forgot-password` -> email via Resend SMTP -> `/auth/callback?next=/reset-password` -> password updated -> `/login?notice=password_updated` displays banner and new password logs in.
5. **Staff Invite Acceptance & Security:** Valid invite grants exact role + `branch_ids`; wrong-email session is rejected; expired/revoked/replayed/concurrent invites fail cleanly; existing owner cannot be downgraded by accepting a lower invite.
6. **Role, Branch & Cross-Gym Isolation:** `staff` with `0` `user_branch_access` rows fails closed; Gym A user gets `0` Gym B `profiles` or `gyms`; member portal user cannot access `/app/[gymId]/*`.

---

## L. Decisions & Limitations

### Decisions Requiring Owner Approval
1. **Email Verification at Signup:** Enable mandatory email confirmation on launch (using Resend SMTP) or keep instant signup without email confirmation initially?
2. **Initial Trial Tier & Duration:** Standardize on **14-day `starter`** (matching Landing/Signup copy) or **60-day `pro` pilot** (matching `completeOnboardingAction` / `guard.ts`)?
3. **Member Invite Identity Rule:** Since Indian gym members may sign up without a pre-recorded email, enforce strict email match for **staff only**, while guarding member claim with `user_id IS NULL` + phone/token?
4. **Password Reset Post-Success UX:** Sign user out and show `/login?notice=password_updated`, or auto-redirect straight into their workspace?
5. **`manager` `financial:view` Capability:** Grant `financial:view` to `manager` or restrict `/payments` & `/expenses`?

### Limitations / Unverified External State
- Deployed Supabase DB functions, `pg_policies`, Auth email templates, Site URL/Redirect allowlists, Vercel env vars, and Hostinger/Resend DNS records were **not** modified or queried live during this local codebase inspection.

---

## M. Technical Learning Summary (Quick Reference)

- **How Authentication Works:** Browser submits `/login`, `/signup`, `/forgot-password`, or `/invite/*` -> Supabase Auth issues JWT cookies -> `proxy.ts` (`updateSession` in `lib/supabase/middleware.ts`) checks `getClaims()` on every request and forwards `x-verified-user` -> Server Components/Actions read `getCachedUser()` (`lib/supabase/server.ts`) and check workspace/role/branch permissions via `getAuthorizedActionContext()` (`lib/auth/guard.ts`).
- **How Onboarding Works:** Signup (`lib/actions/auth.ts`) creates the auth user and calls the `create_owner_account` SQL RPC (`supabase_schema.sql`), which atomically creates `profiles`, `accounts`, `gyms`, `'Main Branch'`, and `gym_users` (`owner`). The fallback `/onboarding` page (`lib/actions/onboarding.ts`) currently fails due to direct `gyms`/`branches.phone` writes before calling the RPC.
- **Key Frontend Files:** `app/page.tsx`, `app/login/page.tsx`, `app/signup/page.tsx`, `app/forgot-password/page.tsx`, `app/reset-password/page.tsx`, `app/onboarding/*`, `app/select-workspace/page.tsx`, `app/invite/{staff,member}/[token]/*`, `app/portal/[gymId]/layout.tsx`, `components/layout/shell-controls.tsx`.
- **Key Backend Files:** `proxy.ts`, `app/auth/callback/route.ts`, `lib/supabase/{middleware,server,client}.ts`, `lib/actions/{auth,onboarding,invitations}.ts`, `lib/auth/{guard,redirect,invitations,roles,capabilities,trial,branch-context}.ts`.
- **Key Supabase Tables & RPCs:** Tables: `auth.users`, `profiles`, `accounts`, `gyms`, `branches`, `gym_users`, `user_branch_access`, `invitations`, `members`. App-called RPCs: `create_owner_account`, `verify_invitation_token`, `accept_invitation`. RLS Helpers: `is_gym_owner`, `is_gym_staff`, `has_branch_access`, `is_member_owner`, `get_member_branch_id`.
