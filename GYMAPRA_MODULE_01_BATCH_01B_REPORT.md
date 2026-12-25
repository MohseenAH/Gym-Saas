# GymApra V2 — Module 01, Batch 01-B Implementation & Verification Report

**Branch:** `ui/prelaunch-refinement` (`06fdd44` + Batch 01-B uncommitted working tree changes)  
**Scope:** Production Next.js integration of the approved public landing page and unified dual-theme architecture (`obsidian-ember` & `titanium-chalk`) across public entry (`/`), `/login`, `/signup`, `/forgot-password`, and `/reset-password`.  
**Database / Backend / Git:** Zero database schema, migration, RLS policy, RPC, authentication business logic, commit, push, merge, or deploy actions performed by this batch.

---

## 1. Files Modified, Created, and Removed

### Modified (Batch 01-B)
- `v2/lib/themes/auth-themes.ts` — Shared 2-theme public engine (`obsidian-ember` default dark + `titanium-chalk` light), isolated `gymapra_public_theme` storage key (`gymapra-public-theme` legacy migration), and `usePublicTheme` built on `useSyncExternalStore`.
- `v2/app/layout.tsx` — Updated `theme-init` `<Script strategy="beforeInteractive">` so public routes (`/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`) resolve `gymapra_public_theme` (default `obsidian-ember`), leaving authenticated routes reading `gymapra_theme`. Removed `maximumScale: 1` from `viewport` to allow pinch-zoom accessibility.
- `v2/app/globals.css` — Updated `[data-auth-surface]` fallback mappings (`obsidian-champagne` -> `obsidian-ember`, `glacier-frost` -> `titanium-chalk`).
- `v2/components/auth/auth-theme-toggle.tsx` — Added `PublicThemeToggle` (`placement="viewport" | "inline"`) rendering an icon-only Sun/Moon control (`38x38px`) with pure-CSS `.dark` icon visibility to avoid SSR hydration flash, keeping `AuthThemeToggle` as a fixed top-right viewport wrapper.
- `v2/components/auth/auth-split-layout.tsx` — Kept `<AuthThemeToggle />` fixed in the top-right viewport corner across all breakpoints (`fixed top-3.5 right-3.5 sm:top-5 sm:right-5 z-40`), preserving the 48/52 desktop split photography card, medium dark overlay, and mobile header clearance (`pr-12`).
- `v2/lib/config/company.ts` — Preserved `COMPANY_CONTACT` (`+91 91564 13365`, `tel:+919156413365`, `https://wa.me/919156413365`, `support@gymapra.com`) and added `PUBLIC_CONTACT_NOTICE`, `buildSupportEnquiryText`, and `buildSupportWhatsAppUrl`.
- `v2/app/page.tsx` — Replaced legacy landing composition with Server Component orchestration (`getCachedUser()` redirect guard preserved, `https://gymapra.com` canonical/OpenGraph `metadata`, `Organization` / `WebSite` / `SoftwareApplication` JSON-LD, SSR marketing sections + isolated interactive islands).
- `v2/components/landing/landing-faq.tsx` — Accessible single-item accordion using `FAQ_ITEMS` (`aria-expanded`, `aria-controls`).
- `v2/components/landing/landing-navbar.tsx` — Morphing sticky navbar (`scrolled` state), active section highlight, scroll progress indicator, integrated icon-only `PublicThemeToggle`, `/login` & `/signup` CTAs, matching visible `"GYMAPRA"` link semantics, and Escape-closable mobile menu drawer.
- `v2/tests/unit/auth-themes.test.ts` — Updated for `obsidian-ember` + `titanium-chalk` public dual theme, `gymapra_public_theme` isolation from `gymapra_theme`, and preservation of all 4 `VALID_THEMES`.
- `v2/tests/unit/company-contact.test.ts` — Added unit coverage for `PUBLIC_CONTACT_NOTICE`, `buildSupportEnquiryText`, and URL-encoded `buildSupportWhatsAppUrl`.
- `v2/tests/unit/landing-ui.test.ts` — Updated SSR tests covering canonical metadata, hero/demo/migration/pricing/roadmap/FAQ/services copy, JSON-LD, zero `backdrop-blur`, and zero `/privacy` or `/terms` broken links.
- `v2/tests/e2e/landing-and-navigation.spec.ts` — Expanded to cover Landing sections, 4-tab isolated demo, Quick Migration modal (`tel:`/`wa.me`, Escape focus return), FAQ accordion, motion pause toggle, dual-theme persistence & `gymapra_theme` isolation, all 8 responsive viewports (`320`–`1920px`), auth keyboard accessibility, and recovery flows.

### Created (Batch 01-B)
- `v2/lib/landing/landing-data.ts` — Shared fictional 6-member sample dataset (`INITIAL_DEMO_MEMBERS`), navigation links, proposed `PRICING_PLANS` (`Starter` ₹999, `Pro` ₹1,999), `ROADMAP_ITEMS`, `FAQ_ITEMS`, `GROWTH_SERVICES`, `GROWTH_BUNDLES`, and format helpers (`formatMoneyINR`, `getInitials`).
- `v2/components/landing/gymapra-landing.css` — Scoped `.ga-site` stylesheet mapped to live theme CSS tokens (`--background`, `--card`, `--foreground`, `--primary`, etc.) with dual-theme overrides, keyframe grid drift & orange light trails, pointer spotlight & magnetic CTA variables, reduced-motion / offscreen / hidden pause rules, high-contrast light-mode hero gradient (`#9a3412 -> #c2410c -> #e65300`), and mobile breakpoints (`1120px`, `950px`, `650px`).
- `v2/components/landing/landing-brand.tsx` — Official brand lockup using `/brand/gymapra-symbol.svg`.
- `v2/components/landing/landing-charts.tsx` — Reusable SVG sparkline `LandingChart` and demo status pill (`DemoStatusPill`).
- `v2/components/landing/landing-chrome.tsx` — Isolated client shell managing scroll progress (`--ga-progress`), offscreen hero pause (`ga-hero-away`), `visibilitychange` pause (`ga-hidden`), `IntersectionObserver` scroll reveals (`.ga-reveal` / `.ga-in`), `prefers-reduced-motion` (`useSyncExternalStore`) + manual pause toggle, focus-trapped accessible Contact Dialog, pointer spotlight cards, and magnetic CTAs.
- `v2/components/landing/landing-interactive-demo.tsx` — Isolated 4-tab client demo (`Dashboard`, `Members` + Member Profile `Overview` / `Payments` / `Attendance`, `Follow-ups` English / Hindi / Marathi preview + note toggle, `Attendance` manual check-in + expired plan lock), animated counters, branch filter, and Reset button. Zero Supabase/server/network mutations.
- `v2/components/landing/landing-sections.tsx` — Server-rendered marketing sections (`LandingHeroSection`, `LandingDemoSection`, `LandingMigrationSection`, `LandingWorkflowSection`, `LandingFeaturesSection`, `LandingMobileShowcaseSection`, `LandingPricingSection`, `LandingRoadmapSection`, `LandingFaqSection`, `LandingServicesSection`, `LandingFinalCtaSection`, `LandingFooter`).
- `v2/GYMAPRA_MODULE_01_BATCH_01B_REPORT.md` — This report.

### Removed (Obsolete Legacy Landing Components)
- `v2/components/landing/landing-hero-waves.tsx` (confirmed zero remaining references before deletion)
- `v2/components/landing/landing-illustration.tsx` (confirmed zero remaining references before deletion)

*(Note: Unrelated concurrent edits in the shared `v2/` working tree exist in `lib/actions/members.ts`, `lib/actions/memberships.ts`, `lib/actions/payments.ts`, `components/members/*`, `supabase/*`, and `lib/migration/*` and were left strictly untouched.)*

---

## 2. Components and Symbols Reused

- Official assets: `public/brand/gymapra-symbol.svg`, `public/images/auth-gym-dumbbells.jpg`, `public/icons/icon.svg`, `public/icons/apple-touch-icon.png`.
- Existing theme configuration & helpers: `VALID_THEMES`, `isDarkTheme` (`lib/theme.ts`, `lib/themes/theme-config.ts`).
- Existing contact configuration: `COMPANY_CONTACT` (`lib/config/company.ts`).
- Existing auth layout & routes: `AuthSplitLayout`, `AuthBrandMark`, `getCachedUser`, `resolvePostLoginRedirect`, `PRODUCTION_APP_URL` (`lib/auth/invitations.ts`), `/login`, `/signup`, `/forgot-password`, `/reset-password`.
- Existing UI icon library & utilities: `lucide-react` icons cleanly integrated without installing external packages or adding Framer Motion / Vite runtimes.

---

## 3. Theme Architecture

- **Public Routes (`/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`):**
  - Strictly scoped to `obsidian-ember` (Black & Orange, default `#0E0E10` bg / `#FF6500` primary / `#09090A` on-primary) and `titanium-chalk` (White & Black, `#F4F5F7` bg / `#18181B` primary / `#FFFFFF` on-primary).
  - Persisted under **`gymapra_public_theme`** via `beforeInteractive` script in `app/layout.tsx` and synced reactively in `usePublicTheme()` via `useSyncExternalStore` + `gymapra-public-theme-change` & `storage` listeners (migrating legacy `gymapra-public-theme` when present).
  - Toggle button (`PublicThemeToggle`) displays only Sun/Moon SVG icons (no visible theme labels), placed inside the Landing navbar (`placement="inline"`) and fixed at the top-right viewport corner (`placement="viewport"`) on auth pages.
- **Authenticated Application Routes (`/app/*`):**
  - Preserve all 4 `VALID_THEMES` (`titanium-chalk`, `glacier-frost`, `obsidian-champagne`, `obsidian-ember`) stored independently under **`gymapra_theme`**.
  - Switching public themes on `/` or `/login` never overwrites `localStorage.gymapra_theme` (verified in unit & Playwright tests).

---

## 4. Implemented Landing Sections and Animations

Implemented in order from top to bottom cleanly via SSR sections + isolated client interactivity:
1. **Navbar (`LandingNavbar`)**: Brand lockup, anchor navigation (`Live demo`, `Quick migration`, `Features`, `Pricing`, `Our services`), scroll-driven compact state & active section underline, top scroll progress hairline, icon-only theme toggle, `/login`, `/signup`, mobile drawer.
2. **Hero (`LandingHeroSection`)**: Animated architectural grid backdrop (`4s` drift cycle) + dual travelling orange light trails, immediate full-opacity transform reveal (`ga-rise`, no opacity-fade LCP delay), `Run your gym. From anywhere.`, `/signup` + `#demo` CTAs with desktop pointer magnetic vars & spring press states, trust ticks, and `HeroMotionToggle` pause control. Continuous background motion automatically pauses when scrolled past hero (`ga-hero-away`), when tab is hidden (`ga-hidden`), on manual pause (`ga-motion-paused`), and under `@media (prefers-reduced-motion: reduce)`.
3. **Interactive Product Tour (`LandingDemoSection` / `LandingInteractiveDemo`)**: 4-tab isolated workspace (`Dashboard`, `Members`, `Follow-ups`, `Attendance`) with `Sample data` badge, branch filter, animated KPI counters, inline trend SVG chart, and Reset control.
4. **Quick Migration (`LandingMigrationSection`)**: Assisted-only 3-stage workflow (`Your existing records` -> `We help prepare your data` -> `Your digital gym`) with CSS animated connectors, Pune conditional visit notice, Call/WhatsApp dialog trigger, and protected-transfer reminder.
5. **Compact Daily Workflow (`LandingWorkflowSection`)**: 4-step strip (`Create plans -> Import members -> Run your gym -> Track & grow`).
6. **Feature Bento Grid (`LandingFeaturesSection`)**: Cursor-responsive subtle spotlight cards covering Dashboard & Reports, Members & Memberships, Manual Payments & Receipts, Expenses, Attendance & Follow-ups, and Multi-Branch permissions.
7. **Mobile & Multi-Branch Showcase (`LandingMobileShowcaseSection`)**: Desktop + mobile device illustration previewing workspace continuity.
8. **Pricing (`LandingPricingSection`)**: Proposed monthly Starter (`₹999`/mo) & Pro (`₹1,999`/mo) cards with disclaimer that final entitlements and billing terms are confirmed at activation.
9. **Upcoming Releases (`LandingRoadmapSection`)**: 6 cards marked `Coming soon` (`GymApra Automation`, `Gym Intelligence`, `Razorpay Payments`, `Member Portal`, `QR Attendance`, `Native Mobile App`), no unreleased prices published.
10. **FAQ (`LandingFaqSection`)**: 7 owner Q&A items in accessible single-open accordion.
11. **Growth Services (`LandingServicesSection`)**: Positioned below FAQ (`Meta Ads Management`, `Custom Gym Websites`, `Social Media Management`, and 3 quotation-based bundles opening the prefilled Contact Dialog).
12. **Final CTA & Footer (`LandingFinalCtaSection`, `LandingFooter`)**: `/signup`, `Talk to us` Contact Dialog trigger, navigation anchor columns, omitting broken `/privacy` and `/terms` links.

---

## 5. Demo Verification

Verified both via unit SSR checks and interactive Chromium Playwright tests (`tests/e2e/landing-and-navigation.spec.ts`):
- **Fictional Data & Isolation:** Uses exclusively the 6 hardcoded fictional members in `INITIAL_DEMO_MEMBERS` (`Harsh Deshmukh`, `Aarav Kulkarni`, `Sneha Patil`, `Rohan Joshi`, `Priya Sharma`, `Vikram Nair`) under `IronCore Fitness`; zero Supabase clients, server actions, or real communication dispatch.
- **Dashboard Tab:** Branch dropdown (`All branches`, `Main Branch`, `Baner`) updates KPI counts and attention queue; KPIs animate smoothly when motion is enabled.
- **Members Tab + Profile Sub-Tabs:** Name search + membership status filter (`All`, `Active`, `Expiring`, `Expired`) filter rows; clicking a member opens Member Profile with working `Overview`, `Payments`, and `Attendance` sub-tabs and a deep link to `Follow-ups`.
- **Follow-ups Tab:** Switches message previews cleanly between `English`, `Hindi`, and `Marathi`; `Mark sample contact` updates state cleanly (`Contact noted`) without opening `tel:` or `wa.me` links.
- **Attendance Tab:** Prevents checking in `Expired` plans (`Expired plan` button disabled), allows one-click sample check-in updates (`Checked in`), and restores initial demo state via `Reset demo`.

---

## 6. Actual Build and Test Results

### Checks Run After Final Batch 01-B Code Edits (`app/layout.tsx`, `landing-navbar.tsx`, `landing-sections.tsx`)
1. **Targeted ESLint (`npx eslint --max-warnings 0` on all Batch 01-B source & test files):**
   - **Result:** Passed (`0` errors, `0` warnings).
2. **Targeted Unit Tests (`npx vitest run tests/unit/auth-themes.test.ts tests/unit/company-contact.test.ts tests/unit/landing-ui.test.ts tests/unit/auth-actions-batch1.test.ts tests/unit/auth-recovery-and-redirects.test.ts tests/unit/invitation-url.test.ts`):**
   - **Result:** **6 / 6 files passed (53 / 53 tests)** — `auth-themes.test.ts` (5), `company-contact.test.ts` (5), `landing-ui.test.ts` (2), `auth-actions-batch1.test.ts` (8), `auth-recovery-and-redirects.test.ts` (18), `invitation-url.test.ts` (15).
3. **Full Unit Suite (`npm run test:unit` before final 3-line a11y fix):**
   - **Result:** 41 / 42 files passed (**364 passed**). The **only 3 failures** were pre-existing in `tests/unit/setup-onboarding-modal.test.ts` (`0%` / `50%` text expectations against onboarding copy from prior batches). *(Note: not re-run globally after `23:39` concurrent external edits to `members.ts`/`payments.ts`/`memberships.ts`.)*
4. **TypeScript Typecheck (`npm run typecheck`):**
   - Clean (`TSC=0`) across the entire repository during earlier verification (`task-2081`).
   - On the final post-fix run (`task-2168`), **zero errors** originated in any Batch 01-B file; however, `tsc --noEmit` exited `2` due to **pre-existing/concurrent external edits** timestamped `23:38–23:39` in `lib/actions/members.ts`, `lib/actions/memberships.ts`, and `lib/actions/payments.ts`, leaving `components/members/bulk-import-modal.tsx`, `components/members/renew-membership-modal.tsx`, `lib/actions/payments.ts`, `tests/unit/bulk-import-v2.test.ts`, and `tests/unit/member-import.test.ts` out of sync.
5. **Next.js Production Build (`npm run build`):**
   - Compiled and passed cleanly (`exit 0`, all routes built cleanly) prior to the external `23:38–23:39` edits in `payments.ts` / `members.ts`. A post-fix `npm run build` was intentionally avoided so TypeScript checks on unrelated broken concurrent edits in `payments.ts` would not erase the valid `.next` production build directory.
6. **Playwright E2E (`npx playwright test tests/e2e/landing-and-navigation.spec.ts` against `next dev -p 3001` serving the latest post-fix edits):**
   - **Result:** **9 / 9 passed** (`53.5s`), verifying Landing copy/FAQ/Migration modal/JSON-LD, 4-tab isolated Demo, navigation across `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, dual-theme persistence + `gymapra_theme` isolation, password manager / Tab focus / Enter toggle, forgot-password rate limit & generic confirmation, callback invalid/pkce recovery handling, empty signup block, and zero horizontal overflow across all **8 viewports** (`1920x1080`, `1440x900`, `1366x768`, `1024x768`, `768x1024`, `390x844`, `360x800`, `320x568`).
   - Screenshots captured for both `obsidian-ember` and `titanium-chalk` across Desktop (`1440x900`) and Mobile (`390x844`) and visually inspected (no clipping, no toggle overlap, crisp dark/light contrast).

---

## 7. Performance & Lighthouse Measurements

Measured locally using `npx lighthouse` (`v13.8.0`) with Playwright Chromium (`chromium-1243`) against localhost (laboratory measurements — not field/real-user INP or CrUX data):

| Run Context | Target | Perf | A11y | Best Practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|---|
| Pre-a11y-tweak Prod Build (`next start :3001`) | Desktop (`--preset=desktop`) | **100** | 92 | **100** | **100** | **0.3s** | **0.3s** | **20ms** | **0** |
| Pre-a11y-tweak Prod Build (`next start :3001`) | Mobile (4× CPU throttle) | 86 | 92 | **100** | **100** | **1.1s** | **1.1s** | 540ms | **0** |
| Post-a11y-fix Updated Code (`next dev :3002`) | Desktop (`--preset=desktop`) | — | **100** | — | **100** | — | — | — | — |
| Post-a11y-fix Updated Code (`next dev :3002`) | Mobile | — | **100** | — | **100** | — | — | — | — |

Notes on Mobile Performance (`86` vs `90+` target):
- `LCP` (`1.1s <= 2.5s`) and `CLS` (`0 <= 0.1`) cleanly met targets.
- Mobile TBT (`540ms`) under simulated 4× CPU throttling was driven primarily by initial style/layout calculation across the full marketing + demo DOM (`1,822ms` `styleLayout`) and initial client hydration (`584ms` `scriptEvaluation`), plus CSS chunk parsing (`310ms` render-blocking insight). Full production performance should be re-measured once concurrent `members.ts`/`payments.ts` work settles and `next build` runs cleanly on the latest tree.

---

## 8. Commercial Claims Verified or Deferred

| Public Claim / UI Item | Repository / Code Verification | Status / Alignment |
|---|---|---|
| Contact number `+91 91564 13365`, `support@gymapra.com`, `tel:` / `wa.me` | Defined in `v2/lib/config/company.ts`; active in app Help & Support modal. | **Matches repo**, pending explicit owner go-live confirmation of `+91 91564 13365`. |
| Starter `₹999/mo` & Pro `₹1,999/mo` monthly pricing | `v2/supabase/master_schema.sql` has `'starter'`/`'pro'`/`'enterprise'`, but `v2/lib/auth/trial.ts` has hard lockout disabled (`allowed: true`) and zero active tier enforcement or billing integration yet. | Explicitly labeled as **proposed monthly plans** pending workspace activation. **Deferred to billing/enforcement sprint.** |
| 14-day free trial claim on `/signup` | Schema `trial_ends_at` defaults `+14 days`, while `v2/lib/auth/trial.ts` uses `DEFAULT_TRIAL_DAYS = 60` and `v2/lib/actions/gym.ts:140-151` grants 60-day `'pro'` pilot access. | **Discrepancy noted.** Landing hero & pricing CTAs use `Start free trial` without guaranteeing fixed days. Needs reconciliation in onboarding/trial batch. |
| Quick Migration (assisted registers/spreadsheets/CSV) | Previously `.csv` only (`Full Name, Phone, Email, Notes`, max 500 rows / 2 MB); native `.xlsx` / expanded migration currently under active concurrent work in `bulk-import-modal.tsx` & `lib/migration/`. | Public copy avoids claiming direct public upload/OCR or unassisted `.xlsx` automation; promises guided team formatting + review. |
| Automation, Gym Intelligence, Razorpay, Member Portal, QR Attendance, Native Mobile Apps | Either absent or incomplete/in-progress; Member Portal `/portal/*` exists only as a foundational shell. | Explicitly marked **Coming soon** with no prices published. |
| Pune in-person assistance & Growth Services | Operational service offers coordinated via Call / WhatsApp enquiry dialog. | Subject to location/availability and separate quotation; no fixed SLA promised. |

---

## 9. Remaining Publication Blockers

1. **Missing Legal Routes (`/privacy`, `/terms`):** Neither `v2/app/privacy` nor `v2/app/terms` exists (`Test-Path` -> `False`). Footer links were omitted to avoid 404 errors, and legal policies must be authored/approved by the owner before commercial launch.
2. **Unresolved Concurrent Workspace Edits (`lib/actions/members.ts`, `lib/actions/memberships.ts`, `lib/actions/payments.ts`):** Concurrent modifications timestamped `23:38–23:39` currently break `npm run typecheck` in unrelated member import/payment modules and prevent running a clean `npm run build` until reconciled.
3. **Trial Duration & Tier Enforcement Alignment:** Resolve the `14 days` (`master_schema.sql` / `/signup` copy) vs `60 days` (`lib/auth/trial.ts` & `lib/actions/gym.ts`) discrepancy and enforce `Starter` vs `Pro` entitlements prior to paid onboarding.
4. **Owner Approval on Live Contact Channel:** Confirm public publication readiness for `+91 91564 13365` and `support@gymapra.com` operational staffing.

---

## 10. Git State and Rollback Considerations

- **Current Git Branch & HEAD:** `ui/prelaunch-refinement` at commit `06fdd44`. No commits, merges, pushes, or deployments were performed.
- **Working Tree Safety:** Batch 01-B changes are isolated cleanly inside landing, theme, auth-UI, company-contact helper, and public test files. Preserved all prior Batch 01/01-A auth server/recovery logic and left unrelated concurrent work (`members.ts`, `memberships.ts`, `payments.ts`, `bulk-import-modal.tsx`, `supabase/*`) untouched.
- **Rollback:** Reverting Batch 01-B only requires restoring `app/page.tsx`, `app/layout.tsx`, `app/globals.css`, `lib/themes/auth-themes.ts`, `lib/config/company.ts`, `components/auth/auth-split-layout.tsx`, `components/auth/auth-theme-toggle.tsx`, `tests/unit/{auth-themes,company-contact,landing-ui}.test.ts`, `tests/e2e/landing-and-navigation.spec.ts`, and removing `lib/landing/` + new files under `components/landing/`, without touching any database migration or operational app route.
