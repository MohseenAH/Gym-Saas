# GymApra V2 — Module 01, Batch 01-B.2: Final Motion Polish & Localhost Animation Report

**Branch:** `ui/prelaunch-refinement` (`06fdd44 redesign start`, uncommitted for owner review)  
**Target Directory:** `v2/`  
**Live Dev Server Verified:** `http://localhost:3001` (`npx next dev -p 3001` cleanly restarted after clearing stale `.next/dev`)  
**Production Verification Server:** `http://localhost:3003` (`npx next start -p 3003`)

---

## 1. Confirmed Root Cause of the `localhost:3001` Animation Issue

Direct process, filesystem, Windows accessibility, and live browser inspection of `localhost:3001` identified three combined causes:

1. **Stale long-running Next.js dev server (`PID 10524` / `PID 11604`):** `next dev -p 3001` had been running continuously since `08:50:01` (`2026-12-15`) with older `.next/dev/static` (`30-11-2026`) and `.next/dev/server` (`08:51:34`) caches created prior to Batch 01-B.1 edits (`09:17–09:41`) and subsequent `npm run build` runs writing `.next/`. An open browser session against that dev process could hold stale CSS/HMR chunks.
2. **Subtle Batch 01-B.1 text & reveal keyframes (`opacity: 0.92 -> 1`):** `ga-hero-enter` (`0.52s–0.56s`, `opacity: 0.92 -> 1`, `16px`) and `ga-rise` (`opacity: 0.92 -> 1`, `10px`) had so little visual delta that in `next dev` (where hydration and paint run incrementally), above-the-fold text appeared practically static before settling, and section headings lacked internal child staggering.
3. **Host Windows OS animation preference (`Animation effects` disabled):** Win32 probes on this machine reported `SPI_GETCLIENTAREAANIMATION=False`, `SPI_GETMENUANIMATION=False`, `MinAnimate=0`, `TaskbarAnimations=0`, and `UserPreferencesMask[0]=144`. Any system browser or WebView that propagates Windows' OS reduced-motion setting to `@media (prefers-reduced-motion: reduce)` immediately triggers `.ga-site * { animation: none !important; transition: none !important; }` as required by accessibility rules. *(In standard `no-preference` Chromium on cleanly restarted `localhost:3001`, all grids, trails, masked headlines, buttons, and reveals run smoothly.)*

**Resolution on `localhost:3001`:** Stopped only the `v2/` dev processes (`PID 10524` & `PID 11604`), cleared stale `.next/dev` (preserving production `.next/`), and started a clean `npx next dev -p 3001` instance serving the compiled landing CSS and components directly.

---

## 2. Removal of the Visible Play/Pause Control

- Removed `HeroMotionToggle`, `Pause`/`Play` icon imports, `manualPaused`, and `toggleMotionPaused` from [landing-chrome.tsx](file:///C:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/components/landing/landing-chrome.tsx) and [landing-sections.tsx](file:///C:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/components/landing/landing-sections.tsx).
- Removed `.ga-motion-toggle` (desktop & mobile) and `.ga-motion-paused` rules from [gymapra-landing.css](file:///C:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/components/landing/gymapra-landing.css).
- Updated [landing-interactive-demo.tsx](file:///C:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/components/landing/landing-interactive-demo.tsx) to use `prefersReduced` from `LandingChromeContextValue` cleanly.
- Replaced obsolete click assertions in [landing-and-navigation.spec.ts](file:///C:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/tests/e2e/landing-and-navigation.spec.ts) with assertions verifying zero play/pause controls exist (`toHaveCount(0)`).
- Preserved `@media (prefers-reduced-motion: reduce)`, automatic offscreen hero suspension (`.ga-hero-away`), automatic background-tab suspension (`.ga-hidden`), and keyboard focus/escape behavior.

---

## 3. Text Animation Refinements

- **Masked line-by-line hero reveal:** Wrapped `"Run your gym."` and `"From anywhere."` inside `.ga-line-mask` (`overflow: hidden` with descender-safe vertical padding) driven by `@keyframes ga-text-mask-up` (no blur, no letter-by-letter DOM splitting):
  - Line 1 (`.ga-hero-line-1`): `740ms`, `70ms` delay
  - Line 2 (`.ga-hero-line-2`): `760ms`, `175ms` delay (`105ms` stagger)
  - Supporting copy (`.ga-hero p`): `620ms` (`ga-hero-enter`), `260ms` delay (overlapping line 2 cleanly)
  - Verified on `localhost:3001`: `ga-line-mask` count `2`, computed `ga-text-mask-up` / `ga-hero-enter` timings active under `no-preference` and disabled (`animationName: "none"`) under `reducedMotion: "reduce"`.
- **Section headings & content fallback:** Staggered `.ga-section-heading .ga-eyebrow` (`0ms`), `h2` (`85ms`), and `p` (`170ms`) on `.ga-in` reveal under `0.62s cubic-bezier(0.22, 1, 0.36, 1)`; unenhanced/JS-disabled markup remains visible at `opacity: 1` (`[data-reveal-pending="true"]` is set strictly by client JS).

---

## 4. Button Animation Refinements

- Unified `.ga-btn-inner` + shared `useMagneticHandlers` across `MagneticActionLink`, button-variant `ContactDialogTrigger`, and desktop nav CTA in [landing-navbar.tsx](file:///C:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/components/landing/landing-navbar.tsx) and [landing-chrome.tsx](file:///C:/Users/Arc/.gemini/antigravity/scratch/Gym-Saas/v2/components/landing/landing-chrome.tsx).
- Removed the continuous infinite `ga-cta-shine` animation on `.ga-btn-primary::before` (eliminating periodic button flashing).
- Added smooth one-way light-reflection sweeps on `.ga-btn-primary::before` and `.ga-btn-secondary::before` triggered on `:hover` / `:focus-visible` (`0.72s cubic-bezier(0.22, 1, 0.36, 1)`), soft ambient primary glow, `-2px` hover lift, `3.5px` directional `svg` arrow slide (including `.ga-textbtn` and `.ga-feature-link`), controlled press scale (`0.972`, `90ms`), and desktop-only magnetic hover (`±3px` X, `±2px` Y) with stationary clickable hit rects (`primaryHitStationary: true` verified on `localhost:3001`).

---

## 5. Animation Timing and Easing Decisions

- **Standard deceleration curve:** `cubic-bezier(0.22, 1, 0.36, 1)` across hero reveals, scroll reveals, magnetic reset, light sweeps, mobile drawer, demo sliding tabs, and FAQ chevron rotation.
- **Scroll-reveal calibration:** Tightened `IntersectionObserver` to `{ threshold: 0.08, rootMargin: "0px 0px -60px 0px" }` with immediate `unobserve` on `.ga-in` so sections reveal cleanly inside view without flickering or re-animating on backward scroll (`backwardScrollStillRevealed: true`).
- **Grid & light beams:** Preserved continuous diagonal grid drift (`.ga-grid-drift`), horizontal trails (`.ga-trail-one`, `.ga-trail-two`), vertical trails (`.ga-trail-v1`, `.ga-trail-v2`), glowing nodes, and `.ga-hero-aura`, refining both-end gradient fades on light trails and preserving mobile grid/beam animation under `max-width: 650px`.

---

## 6. Both-Theme and Mobile Verification (`localhost:3001` + Production `:3003`)

- **`obsidian-ember` (dark) & `titanium-chalk` (light):** Verified live on `localhost:3001` with reload persistence (`gridMoves: true` after theme toggle + reload).
- **Mobile (`390x844`):** Verified `gridMoves: true`, `trailMoves: true`, `overflowX: false`, mobile drawer open/close, mobile 4-tab indicator slide, and vertical migration connector on `localhost:3001`.
- **Inspected Screenshots:** Visually verified `3001-hero-dark.png`, `3001-hero-light.png`, and `3001-mobile-dark.png` showing crisp grid lines, beams, glowing nodes, masked hero typography, button hierarchy, and absence of the play/pause button.

---

## 7. Recordings Captured from `localhost:3001`

- [desktop-3001-obsidian-ember.webm](file:///C:/Users/Arc/.gemini/antigravity/brain/eafc90cf-554a-4290-bd47-a2f4bd235824/scratch/batch-01b2-recordings/desktop-3001-obsidian-ember.webm) (`1,939,262` bytes)
- [desktop-3001-titanium-chalk.webm](file:///C:/Users/Arc/.gemini/antigravity/brain/eafc90cf-554a-4290-bd47-a2f4bd235824/scratch/batch-01b2-recordings/desktop-3001-titanium-chalk.webm) (`833,371` bytes)
- [mobile-3001-obsidian-ember.webm](file:///C:/Users/Arc/.gemini/antigravity/brain/eafc90cf-554a-4290-bd47-a2f4bd235824/scratch/batch-01b2-recordings/mobile-3001-obsidian-ember.webm) (`678,237` bytes)

Zero `console.error` or `pageerror` events recorded (`errors: []`).

---

## 8. Production Build and Test Results (Post-Final Edit)

- **ESLint (`--max-warnings 0` on landing components, `auth-theme-toggle.tsx`, E2E spec, `landing-ui.test.ts`):** Passed (`0` errors, `0` warnings).
- **TypeScript (`npm run typecheck`):** Passed (`tsc --noEmit`, `0` errors).
- **Production Build (`npm run build`):** Passed (`next build` Next.js `16.3.0`).
- **Playwright E2E (`tests/e2e/landing-and-navigation.spec.ts` on `next start -p 3003`):** **`10 / 10` passed** (`37.2s`, `0` horizontal overflow across all 8 responsive viewports).
- **Vitest Unit Suite (`npm run test:unit`):** **`45 / 47` files passed (`384 / 388` tests passed)**, including `landing-ui.test.ts` (`2/2`), `auth-themes.test.ts` (`5/5`), and `company-contact.test.ts` (`5/5`). Pre-existing/scope-external failures unchanged:
  - `tests/unit/pwa-manifest.test.ts:90` (`exports viewport restricting pinch-zoom on mobile inputs` expects `maximumScale: 1`, removed for Lighthouse `100` Accessibility).
  - `tests/unit/setup-onboarding-modal.test.ts:28,49,64` (`createPortal` SSR assertions outside landing scope).

---

## 9. Performance Comparison Against Batch 01-B.1 (`next start -p 3003`)

| Profile & Metric | Batch 01-B.1 | Batch 01-B.2 | Notes |
| --- | --- | --- | --- |
| **Desktop Performance** | `100` | **`100`** | A11y `100`, Best Practices `100`, SEO `100` |
| **Desktop FCP / LCP / TBT / CLS / SI** | `0.3s / 0.3s / 0ms / 0 / 0.6s` | **`0.3s / 0.3s / 30ms / 0 / 0.7s`** | `forcedReflow: 1` (pass) |
| **Mobile Performance** | `94` | **`94`** | Target `>= 94` maintained; A11y/BP/SEO `100` |
| **Mobile FCP / LCP / TBT / CLS / SI** | `1.1s / 1.1s / 280ms / 0 / 1.4s` | **`1.2s / 1.2s / 260ms / 0 / 2.1s`** | `TBT` improved `-20ms`; `forcedReflow: 1` (pass) |

---

## 10. Remaining Blockers

1. **Host OS Reduced-Motion Flag (`SPI_GETCLIENTAREAANIMATION=False`):** Because Windows `Animation effects` is currently turned off on this workstation, any browser or desktop WebView that honors the OS accessibility flag will evaluate `prefers-reduced-motion: reduce` and pause animations cleanly until enabled in Windows Settings (`Accessibility -> Visual effects -> Animation effects`).
2. **Mobile Simulated TBT (`260ms`):** Still `60ms` above an aspirational `200ms` 4x-throttled Moto G4 threshold due to shared root/Tailwind evaluation outside Batch 01-B.2 scope, while achieving **`94` Mobile Performance** (matching Batch 01-B.1's `94` baseline).
3. **Unchanged Non-Landing Unit Failures:** `tests/unit/pwa-manifest.test.ts:90` (`maximumScale: 1` vs A11y `100`) and `tests/unit/setup-onboarding-modal.test.ts:28,49,64` remain untouched outside this batch's scope.
