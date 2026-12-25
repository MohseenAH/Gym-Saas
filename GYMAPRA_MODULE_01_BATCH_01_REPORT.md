# GymApra V2 — Module 01, Batch 01 Implementation Report

## 1. Summary & Scope Completed
Batch 01 of the Module 01 (Authentication & Onboarding) refinement has been implemented inside `v2/` without altering Supabase schemas, migrations, RLS policies, dependencies, or production records. Completed work covers:
- Production origin hardening to `https://gymapra.com` across auth recovery and invitation helpers.
- Shared password policy (`min 8` characters, no forced composition rules, no `.trim()` mutation) applied cleanly to password reset.
- Hardened `/auth/callback` supporting both `?token_hash=&type=` (`verifyOtp`) and PKCE `?code=` (`exchangeCodeForSession`), blocking unverified/ordinary sessions from entering `/reset-password`.
- SSR-gated `/reset-password` with server-side recovery validation, global sign-out (`scope: "global"`), explicit `cleanup` retry recovery state, and clean `/login?notice=password_updated` return.
- Refined Login (`/login`), Forgot Password (`/forgot-password`), and Reset Password (`/reset-password`) UI using a unified floating split-card architecture (`AuthSplitLayout`) styled strictly with the four finalized `app/globals.css` theme tokens (`titanium-chalk`, `glacier-frost`, `obsidian-champagne`, `obsidian-ember`).

---

## 2. Git Branch, Commit & Repository State
- **Target Repository:** `c:\Users\Arc\.gemini\antigravity\scratch\Gym-Saas\v2`
- **Branch (`git -C v2`):** `ui/prelaunch-refinement`
- **Base Commit (`git -C v2`):** `06fdd44`
- **Commit / Push Status:** Uncommitted on `ui/prelaunch-refinement` for owner review; unrelated pre-existing uncommitted work preserved untouched.

---

## 3. File Inventory (Batch 01)

### Created Files
- `v2/lib/auth/password-policy.ts` — Shared 8-character policy (`MIN_PASSWORD_LENGTH`, `newPasswordSchema`, `resetPasswordSchema`, `evaluatePasswordStrength`).
- `v2/lib/auth/recovery.ts` — Recovery session marker serialization, AMR inspection, OTP type checks, and `evaluateRecoverySessionAccess()`.
- `v2/components/auth/auth-primitives.tsx` — `AuthBrandMark`, `AuthBanner`, `AuthIconBadge`, `AuthInput`, `AuthPasswordInput`, `AuthPasswordStrength`.
- `v2/app/login/login-client.tsx` — Refined Screen 01 Login interactive client form (`Welcome back`, `Log in`, `Start free trial`).
- `v2/app/reset-password/reset-password-client.tsx` — Refined Screen 05 Reset Password interactive client (`Set new password`, `Link expired`, `Finish signing out` cleanup retry, `Password updated`).
- `v2/tests/unit/auth-actions-batch1.test.ts` — Unit tests for `loginAction`, `updateRecoveredPasswordAction`, `retryRecoverySignOutAction`, and `logoutAction`.

### Modified Files
- `v2/lib/auth/invitations.ts` — Switched `PRODUCTION_APP_URL` to `https://gymapra.com`, added `ALLOWED_PRODUCTION_ORIGINS` and `getRecoveryRedirectUrl()`.
- `v2/lib/auth/redirect.ts` — Tightened `isSafeInternalRedirect()` against control characters and `/@` targets.
- `v2/app/auth/callback/route.ts` — Added `verifyOtp`, `sb_flow_id` PKCE handling, `AuthPKCECodeVerifierMissingError` classification, sanitized error redirects, removal of `!code && !token_hash` `getUser()` fallback, and HttpOnly `gymapra_recovery_ctx` binding.
- `v2/lib/actions/auth.ts` — Hardened `loginAction()` error mapping, recovery cookie cleanup, `/reset-password` redirect rejection, and inactive-staff detection; added `updateRecoveredPasswordAction()` and `retryRecoverySignOutAction()`; updated `logoutAction()` to clear cookies with `signOut({ scope: "local" })`.
- `v2/lib/supabase/middleware.ts` — Prevents bouncing active recovery-only sessions away from `/login` to `/select-workspace`, and redirects recovery-only sessions attempting protected app paths back to `/reset-password`.
- `v2/app/page.tsx` — Removed unvalidated `gymapra_last_gym_id` cookie shortcut on `/` in favor of `resolvePostLoginRedirect()`.
- `v2/components/auth/auth-split-layout.tsx` — Refactored to the prototype `max-w-[1000px]` `45%/55%` floating split card collapsing at `860px` with `<picture>` avoiding desktop image download on `<861px` mobile, preserving legacy optional props for `/signup`.
- `v2/app/login/page.tsx` — Converted to async Server Component reading `searchParams` directly (eliminating `<Suspense>` spinner flash on load).
- `v2/app/forgot-password/page.tsx` — Refined Screen 04 using Zod email validation, `getRecoveryRedirectUrl()`, generic confirmation copy, 60s UX resend cooldown, rate-limit/network banners, and removal of prototype shortcut button.
- `v2/app/reset-password/page.tsx` — Converted to dynamic Server Component verifying `getUser()`, `getClaims()`, and `gymapra_recovery_ctx` via `evaluateRecoverySessionAccess()`.
- `v2/.env.example` — Updated documented production URL example to `https://gymapra.com`.
- `v2/tests/unit/invitation-url.test.ts` — Updated canonical production URL expectations and added `getRecoveryRedirectUrl` origin-validation tests.
- `v2/tests/unit/auth-recovery-and-redirects.test.ts` — Switched password schema tests to real `password-policy.ts`, tested `evaluateRecoverySessionAccess`, and added route-handler tests for `GET /auth/callback`.
- `v2/tests/e2e/landing-and-navigation.spec.ts` — Updated Login/Signup selectors, fixed landing `Log in` `.first()` locators, verified `/forgot-password`, `/reset-password`, responsive layouts (`320px`, `390px`, `768px`, `1440px`), and all 4 themes.

---

## 4. Production Domain & URL Hardening
- `PRODUCTION_APP_URL` is strictly `"https://gymapra.com"` (`lib/auth/invitations.ts`).
- `getAppBaseUrl()` rejects `localhost`, `127.0.0.1`, `[::1]`, malformed values, and non-HTTPS origins during production runtime (`NODE_ENV === "production"` or `VERCEL_ENV === "production"`), falling back to `"https://gymapra.com"`.
- `getRecoveryRedirectUrl(currentOrigin)` accepts only explicitly trusted origins (`https://gymapra.com`, `https://www.gymapra.com`, or configured `NEXT_PUBLIC_APP_URL`) in production and `localhost`/`127.0.0.1` in local development, returning `<origin>/auth/callback?next=/reset-password`.

---

## 5. Shared Password Policy & Future Batch 02–03 Alignment
- Defined `MIN_PASSWORD_LENGTH = 8` in `v2/lib/auth/password-policy.ts` (`newPasswordSchema` and `resetPasswordSchema`).
- Preserves leading/trailing spaces without `.trim()` mutation and imposes no mandatory uppercase, digit, or symbol constraints.
- Applied immediately to `/reset-password` and `updateRecoveredPasswordAction()`.
- **Deferred to Batches 02–03 (Untouched per Batch 01 scope):**
  - `signupSchema` (`v2/lib/actions/auth.ts`) and `v2/app/signup/page.tsx` (`minLength={6}`).
  - Staff/member invite password forms (`v2/app/invite/staff/[token]/client.tsx`, `v2/app/invite/member/[token]/client.tsx`).
  - Future in-app password-change controls in settings, if added.
- **Preserved:** `loginAction()` continues accepting shorter legacy passwords (`min(1)`).

---

## 6. Authentication Callback & Recovery Session Security
- `GET /auth/callback` supports both:
  - Cross-browser OTP links: `?token_hash=...&type=recovery` -> `supabase.auth.verifyOtp()`.
  - Same-browser PKCE links: `?code=...` (+ optional `sb_flow_id`) -> `supabase.auth.exchangeCodeForSession()`.
- Upstream Supabase errors (`?error=` / `?error_code=`) route cleanly without reflecting raw `error_description` into URLs.
- Missing PKCE code verifiers (`AuthPKCECodeVerifierMissingError` / `pkce_code_verifier_not_found`) redirect recovery attempts to `/reset-password?recovery=pkce_mismatch`.
- Requests lacking both `code` and `token_hash` never fall back to `getUser()` and redirect `/reset-password` attempts to `/reset-password?recovery=invalid`.
- Non-recovery OTP types and OAuth/password PKCE exchanges cannot claim `next=/reset-password`.
- Verified recovery grants an HttpOnly cookie `gymapra_recovery_ctx` bound to `claims.sub` and `claims.session_id` (15-minute TTL). Both `app/reset-password/page.tsx` and `updateRecoveredPasswordAction()` require a passing `evaluateRecoverySessionAccess()` check rejecting ordinary `password` / `oauth` `amr` sessions even if a cookie is forged.
- `middleware.ts` allows active recovery-only sessions to visit `/login` ("Return to login") without auto-bouncing into `/select-workspace`, while redirecting recovery-only sessions away from protected workspace paths until reset/login finishes.

---

## 7. Login Refinement (`/login`, `loginAction`, `app/page.tsx`)
- Preserves Supabase `signInWithPassword()` without enforcing 8-char password creation constraints.
- Maps failures to concise user-safe messages (`Incorrect email or password.`, `Verify your email before logging in.`, `Account access is suspended or unavailable. Contact your gym owner or support.`, rate-limit, and network/unexpected banners).
- Detects deactivated staff (`gym_users.status != 'active'`) when 0 active gyms exist, clears local session, and surfaces the suspended-access banner.
- Rejects `/reset-password` and external URLs in `?redirect=`, deletes any lingering `gymapra_recovery_ctx` cookie, and routes via `resolvePostLoginRedirect()`.
- Removed the unvalidated `gymapra_last_gym_id` cookie shortcut from `app/page.tsx`.

---

## 8. Forgot Password Refinement (`/forgot-password`)
- Validates email with Zod before invoking `supabase.auth.resetPasswordForEmail(email, { redirectTo: getRecoveryRedirectUrl(...) })`.
- Uses the exact generic confirmation copy `"If an account exists for this email address, you will receive a password reset link."` with a 60-second client resend cooldown (UX aid; actual throttling stays server/Supabase enforced).
- Renders dedicated rate-limit and network error banners instead of falsely entering confirmation state.
- Excludes prototype-only simulation shortcuts (`"Open reset link"`).

---

## 9. Reset Password & Session Cleanup (`/reset-password`)
- SSR gate determines `"valid"` vs `"invalid"` (`expired`, `pkce_mismatch`, `ordinary_session`, `missing`, `malformed`) immediately without client timeout flashes.
- Client form validates matching untrimmed 8+ char passwords with optional 4-bar advisory strength feedback (`AuthPasswordStrength`, only marking `8+ chars (required)` as invalid on error).
- `updateRecoveredPasswordAction()` re-checks `evaluateRecoverySessionAccess()`, calls `supabase.auth.updateUser({ password })`, deletes `gymapra_recovery_ctx` + `gymapra_last_gym_id`, and executes `supabase.auth.signOut({ scope: "global" })`.
- If `signOut` fails after password update succeeds, UI switches to `Finish signing out` (`stage: "cleanup"`) offering `Retry sign out` (`retryRecoverySignOutAction()`) without repeating `updateUser()`.
- On full completion, navigates to `/login?notice=password_updated`.

---

## 10. Shared UI Architecture & Theme Compatibility
- Built `AuthSplitLayout` (`min-[861px]:grid-cols-[45%_55%]`, `max-w-[1000px]` floating card, `<picture>` lazy desktop asset handling so mobile `<861px` does not download desktop JPEGs, local assets `/images/auth-gym-dumbbells.jpg` and `/images/auth-gym-kettlebells.jpg`, and `/brand/gymapra-symbol.svg` dual-tone `GymApra` wordmark).
- Uses only existing `v2/app/globals.css` semantic tokens across `titanium-chalk`, `glacier-frost`, `obsidian-champagne`, and `obsidian-ember`.
- Accessible labels, `aria-invalid`, `aria-describedby`, `role="alert"` inline validation, keyboard-accessible eye visibility toggles (`aria-pressed`), and `autoComplete` password-manager compatibility.

---

## 11. Environment & Infrastructure Configuration Notes
- **Vercel Production Environment:** Ensure `NEXT_PUBLIC_APP_URL=https://gymapra.com` is set in Vercel Production env vars (production runtime falls back safely to `https://gymapra.com` even if unset).
- **Supabase Reset Password Email Template (Required for Cross-Browser Recovery):**
  Currently Supabase `resetPasswordForEmail()` uses PKCE; links opened in a different browser fail with `AuthPKCECodeVerifierMissingError` (handled gracefully with `pkce_mismatch` guidance). To make recovery links work cleanly across browsers/devices, set the Supabase Auth Reset Password email template URL to:
  `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`
  and verify `Site URL` is `https://gymapra.com` with redirect allowlist including `https://gymapra.com/auth/callback`.

---

## 12. Verification Results
1. **ESLint (`--max-warnings 0` on all 19 Batch 01 created/modified source & test files):**
   - **Result:** Passed (`0` errors, `0` warnings).
2. **TypeScript (`npm run typecheck`):**
   - **Result:** Passed (`tsc --noEmit` exit code `0`).
3. **Authentication Unit Tests (`npx vitest run tests/unit/invitation-url.test.ts tests/unit/auth-recovery-and-redirects.test.ts tests/unit/auth-actions-batch1.test.ts`):**
   - **Result:** Passed after final edit (`3` test files, `41` tests passed: `15` URL/recovery origin tests + `18` recovery policy/gate/`/auth/callback` route tests + `8` server action tests).
4. **Full Existing Unit Suite (`npm run test:unit` run prior to final `/login` SSR split):**
   - **Result:** `39` test files passed (`349` passed tests), `1` unrelated pre-existing test file failed (`tests/unit/setup-onboarding-modal.test.ts` — `3` assertions failed on legacy modal copy unrelated to Module 01 auth).
5. **Production Build (`npm run build`):**
   - **Result:** Passed (`Next.js 16.3.0 (Turbopack)`, `/login`, `/reset-password`, and `/auth/callback` built cleanly).
6. **Playwright E2E & Responsive/Theme Verification (`npx playwright test tests/e2e/landing-and-navigation.spec.ts` against `npm run start`):**
   - **Result:** Passed (`7/7` Chromium tests passed):
     - Verified Landing -> Login -> Forgot Password -> Login -> Signup navigation, unauthenticated `/reset-password` recovery-expired state, and `/login?notice=password_updated` banner.
     - Verified accessible password visibility toggle (`aria-pressed`), forgot-password validation, 429 rate-limit warning, generic confirmation without fake reset button, and 60s resend cooldown via browser route interception.
     - Verified `/auth/callback?next=/reset-password` without credentials redirects to `/reset-password?recovery=invalid`, and `/reset-password?recovery=pkce_mismatch` copy renders.
     - Verified zero horizontal overflow (`scrollWidth <= innerWidth`), responsive breakpoint collapse (`<= 768px` hidden media vs `1440px` visible split panel), and all 4 CSS themes (`titanium-chalk`, `glacier-frost`, `obsidian-champagne`, `obsidian-ember`) with `0` page errors.

---

## 13. Security & Edge-Case Verification Summary
- Unauthenticated direct navigation to `/reset-password` -> blocked (`Link expired`).
- Ordinary `password` or `oauth` session -> blocked from `/reset-password` SSR and `updateRecoveredPasswordAction()` even with a forged `gymapra_recovery_ctx` cookie.
- Cross-browser/missing-verifier PKCE failure -> clear `Open link in original browser` recovery guidance (`?recovery=pkce_mismatch`).
- Unsafe `?next=` / `?redirect=` (`//`, `https://`, `\`, control chars, `/reset-password` on login/non-recovery OTP) -> rejected safely.
- Passwords with leading/trailing whitespace or 8 lowercase characters -> accepted cleanly without mutation.
- Post-update `signOut({ scope: "global" })` error -> transitions to retry sign-out state without re-running `updateUser`.

---

## 14. Preserved Out-of-Scope Boundaries (Deferred to Batches 02–03)
- `/select-workspace` route preserved (`Do not delete /select-workspace during this batch`).
- Owner signup (`signupOwnerAction`, `/signup` UI), onboarding (`completeOnboardingAction`, `/onboarding`), member/staff invitation RPCs (`accept_invitation`), `create_owner_account`, RLS policies, and `_v2` SQL wrappers left untouched.
- Member portal (`/portal/[gymId]`) business logic left untouched; Google OAuth not added to business auth.

---

## 15. Owner Verification Checklist (Production / Staging Supabase)
1. **Vercel Env:** Confirm `NEXT_PUBLIC_APP_URL=https://gymapra.com` is configured in Vercel Production.
2. **Supabase Recovery Email Template:** Update Reset Password email link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password` and verify cross-browser recovery end-to-end (phone inbox link opened on desktop, or incognito browser).
3. **Live Recovery Cycle:** Request reset on `/forgot-password` -> verify Resend delivery -> open email link -> set new 8+ char password on `/reset-password` -> verify sign-out & `/login?notice=password_updated` banner -> verify old password fails and new password logs in cleanly -> confirm re-clicking the consumed email link renders `Link expired`.
4. **Live Login Error States:** Verify invalid credentials, unconfirmed email (if Confirm Email enabled), and suspended staff feedback against a dedicated test gym account.
