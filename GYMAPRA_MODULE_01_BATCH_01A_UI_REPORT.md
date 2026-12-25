# GymApra V2 — Module 01, Batch 01-A Authentication UI Correction Report

## 1. Objective & Summary
Targeted UI correction for Batch 01 authentication screens (`/login`, `/signup`, `/forgot-password`, `/reset-password`) inside `v2/` on branch `ui/prelaunch-refinement` (`06fdd44`), preserving all completed Batch 01 authentication, recovery, callback, and session-security backend logic cleanly.

Resolved issues identified from the prior review and screenshot:
1. Removed the outer floating card enclosing both the photography and form panels.
2. Replaced it with a full-viewport desktop split-screen (`48%` edge-to-edge sticky gym photography panel / `52%` authentication panel containing an independent centered `max-w-[460px]` card).
3. Fixed vertical logo centering on the photography panel by isolating `<picture>` / scrim layers from flex flow so the official GymApra mark renders top-left and marketing copy renders bottom-left.
4. Restricted the authentication theme switcher cleanly to two choices reusing existing `globals.css` tokens (`Dark — Amber Black` / `obsidian-champagne` and `Light — White Black` / `titanium-chalk`), adding a top-right Sun/Moon pill toggle while leaving all 4 main-application themes intact.
5. Eliminated legacy hardcoded `#10243E`, `bg-white`, `bg-slate-50`, `bg-rose-50`, and `#2563EB` classes across `app/signup/page.tsx`, unified input heights (`42–44px`), added token-driven `-webkit-autofill` rules, shortened Signup heading to `"Create your gym"`, tightened Signup vertical spacing so all 5 fields and CTA fit within `1366×768` without clipping, and removed the misleading `"At least 6 characters"` / `minLength={6}` UI copy without changing Batch 02 backend validation.

---

## 2. Files Created & Modified in Batch 01-A

### Created Files
- `v2/lib/themes/auth-themes.ts` — Exports `AUTH_LIGHT_THEME_ID` (`"titanium-chalk"` / `"White Black"`), `AUTH_DARK_THEME_ID` (`"obsidian-champagne"` / `"Amber Black"`), `AUTH_THEME_OPTIONS`, and `resolveAuthTheme()`.
- `v2/components/auth/auth-theme-toggle.tsx` — SSR-flicker-free compact Sun/Moon theme toggle pill (`useSyncExternalStore` + CSS `.dark` icon swap) persisting via `useGymTheme()` (`localStorage.gymapra_theme`).
- `v2/tests/unit/auth-themes.test.ts` — Unit tests verifying 2-theme auth exposure, fallback mapping, and preservation of all 4 global `VALID_THEMES`.

### Modified Files
- `v2/app/globals.css` — Added `[data-auth-surface]` token scoping so non-auth main-app preferences (`glacier-frost`, `obsidian-ember`) map immediately on frame 0 to White Black / Amber Black on auth routes without mutating saved app preferences, plus token-consistent `-webkit-autofill` styling (`var(--foreground)` / `var(--input-bg)`).
- `v2/components/auth/auth-primitives.tsx` — Added `leftIcon` support, standardized `h-[42px] sm:h-[44px]` input heights, `border-input` + `bg-input-bg`, and `motion-reduce:transition-none` support.
- `v2/components/auth/auth-split-layout.tsx` — Refactored to edge-to-edge full-viewport `lg:grid-cols-[48%_52%]` split screen (`lg:sticky lg:top-0 lg:h-dvh`), medium `bg-black/45` overlay + subtle bottom gradient, top-left logo, bottom-left copy, top-right `AuthThemeToggle`, `<1024px` mobile/tablet single-column header with `<picture>` mobile JPEG gating (`min-width: 1024px`), safe-area padding, and extensible props (`title`, `subtitle`, `anchorSubtext`, `cardWidth`) for upcoming Batch 02–03 screens.
- `v2/app/signup/page.tsx` — Updated heading to `"Create your gym"`, inline `"Start your 14-day free trial · No credit card required"` subtitle, themed `+91` phone prefix, semantic `AuthInput` / `AuthPasswordInput` / `AuthBanner` controls, and removed `"At least 6 characters"` / `minLength={6}` UI attributes without touching `signupOwnerAction`.
- `v2/app/login/login-client.tsx` — Aligned labels (`text-text-secondary`), added consistent `Mail` / `Lock` left icons, and added `motion-reduce:transition-none`.
- `v2/app/forgot-password/page.tsx` — Aligned label (`text-text-secondary`), added `Mail` left icon, and added `motion-reduce:transition-none`.
- `v2/app/reset-password/reset-password-client.tsx` — Aligned labels (`text-text-secondary`), added `Lock` left icons, and added `motion-reduce:transition-none`.
- `v2/tests/e2e/landing-and-navigation.spec.ts` — Updated Signup heading check (`/Create your gym/i`), added 7-viewport geometry/overflow/mobile-image assertions, keyboard Tab/toggle verification, legacy theme mapping token assertions, and automated screenshot capture across both themes.

---

## 3. Theme Token Mappings

| Auth Role | Light — **White Black** (`titanium-chalk`) | Dark — **Amber Black** (`obsidian-champagne`) |
| :--- | :--- | :--- |
| Page Canvas (`--background`) | `#F4F5F7` | `#111111` |
| Form Card (`--card`) | `#FFFFFF` (`border: #E4E4E7`) | `#1C1C1C` (`border: #2E2E2E`) |
| Input Surface (`--input-bg`) | `#FFFFFF` (`border: #D4D4D8`) | `#171717` (`border: #363636`) |
| Headings (`--foreground`) | `#09090B` | `#F5F5F4` |
| Labels (`--text-secondary`) | `#3F3F46` | `#D6D3D1` |
| Descriptions / Muted (`--muted-foreground`) | `#52525B` | `#A8A29E` |
| Primary CTA (`--primary` / `--primary-foreground`) | `#18181B` / `#FFFFFF` | `#C9A66B` / `#141414` |
| Links & Focus Ring (`--ring`) | `#18181B` | `#C9A66B` |

- Main-application theme preservation: `VALID_THEMES` (`titanium-chalk`, `glacier-frost`, `obsidian-champagne`, `obsidian-ember`) and `ThemeSwitcher` inside the app shell remain untouched (`4` themes preserved).
- Future Landing Page reuse: `AUTH_THEME_OPTIONS`, `resolveAuthTheme()`, and `[data-auth-surface]` in `app/globals.css` can be applied directly without creating a second theme engine.

---

## 4. Captured Screenshots
Verified screenshots saved under `C:/Users/Arc/.gemini/antigravity/brain/eafc90cf-554a-4290-bd47-a2f4bd235824/scratch/auth-ui-screenshots/`:
- `login-dark-amber-1440.png`, `login-light-white-1440.png`
- `signup-dark-amber-1440.png`, `signup-light-white-1440.png`, `signup-dark-amber-390.png`, `signup-light-white-390.png`
- `forgot-password-dark-amber-1440.png`, `forgot-password-light-white-1440.png`
- `reset-password-dark-amber-1440.png`, `reset-password-light-white-1440.png`

Visual review confirmed edge-to-edge desktop photography, top-left GymApra logo placement, bottom-left marketing copy, independent centered card (`460px` on desktop), zero clipped fields on Signup across desktop & mobile, crisp contrast in both themes, and single-column mobile layout with top-right Sun/Moon toggle.

---

## 5. Actual Verification Results (Run After Final Edit)
1. **ESLint (`npx eslint --max-warnings 0` on all 12 Batch 01-A created/modified files):**
   - **Result:** Passed (`0` errors, `0` warnings).
2. **TypeScript (`npm run typecheck`):**
   - **Result:** Passed (`tsc --noEmit` exit code `0`).
3. **Authentication Unit Suites (`npx vitest run tests/unit/invitation-url.test.ts tests/unit/auth-recovery-and-redirects.test.ts tests/unit/auth-actions-batch1.test.ts tests/unit/auth-themes.test.ts`):**
   - **Result:** Passed (`4` files, `44` tests passed). Note: prior full `npm run test:unit` run had `3` pre-existing unrelated failures in `tests/unit/setup-onboarding-modal.test.ts`.
4. **Next.js Production Build (`npm run build`):**
   - **Result:** Passed (`Next.js 16.3.0 (Turbopack)`, exit code `0`).
5. **Playwright E2E (`npx playwright test tests/e2e/landing-and-navigation.spec.ts` against `npm run start`):**
   - **Result:** Passed (`7/7` Chromium tests passed):
     - Checked **7 viewports** (`1920×1080`, `1440×900`, `1366×768`, `1024×768`, `768×1024`, `390×844`, `320×568`) across `/login`, `/signup`, `/forgot-password`, and `/reset-password` for zero horizontal overflow (`scrollWidth <= innerWidth`), `<aside>` split proportions (`46%–50%` width, top-left logo `< 80px`, `420–484px` card width), and `1366×768` Signup submit visibility above bottom viewport edge.
     - Confirmed `<picture>` keeps mobile/tablet (`<= 768px`) from downloading desktop JPEGs (`currentSrc` uses transparent pixel data URI).
     - Confirmed top-right toggle switches strictly between `White Black` (`titanium-chalk`) and `Amber Black` (`obsidian-champagne`), persisting across navigation and reloads, and `[data-auth-surface]` converts `obsidian-ember` / `glacier-frost` to the two approved palettes cleanly (`rgb(201, 166, 107)` / `rgb(23, 23, 23)` / `rgb(214, 211, 209)` in Dark, and `rgb(24, 24, 27)` / `rgb(255, 255, 255)` / `rgb(63, 63, 70)` in Light).
     - Confirmed keyboard Tab order & `Enter` toggle for password visibility, Forgot Password mocked 429 & generic confirmation states, and `/auth/callback` recovery failure handling with `0` console page errors.

---

## 6. Remaining Items & Notes
- **Signup Validation Parity (`Batch 02`):** `signupSchema` in `lib/actions/auth.ts` (`min(6)`), email confirmation UX, and `create_owner_account` / onboarding fixes remain intentionally deferred to Batch 02.
- **Unrelated Legacy Test (`setup-onboarding-modal.test.ts`):** `3` pre-existing failures observed in `setup-onboarding-modal.test.ts` during full `test:unit` are outside Module 01 scope and were left untouched.
- **Live Browser Autofill Appearance:** Browser-native `-webkit-autofill` rules matching `var(--input-bg)` and `var(--foreground)` were added to `v2/app/globals.css` and verified syntactically in the production bundle; interactive browser password-manager fill in Chrome/Edge should be spot-checked manually by the owner alongside live Supabase recovery testing.
