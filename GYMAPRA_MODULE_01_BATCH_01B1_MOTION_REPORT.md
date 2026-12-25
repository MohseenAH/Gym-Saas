# GymApra V2 — Module 01, Batch 01-B.1: Motion & Creative Frontend Verification Report

**Branch:** `ui/prelaunch-refinement` (`06fdd44 redesign start`, working tree uncommitted for owner review)  
**Target Directory:** `v2/`  
**Scope:** Targeted motion, interaction polish, and performance refinement of the GymApra public landing experience and public theme toggle without altering authentication logic, operational dashboards, database schema, or installing new npm animation dependencies.

---

## 1. Root Cause of Previously Static / Missing Animations

Runtime inspection against a production build (`scratch/diag-motion.mjs`, `lighthouse-b11-mobile.json`, and component/CSS inspection) identified three concrete root causes:

1. **Mobile motion disabled in media query:** `v2/components/landing/gymapra-landing.css` contained `.ga-grid-drift, .ga-grid-trail { animation: none; }` inside `@media (max-width: 650px)`, completely disabling hero background grid drift and light beams on mobile viewports.
2. **Imperceptible reveal keyframes & forced-reflow observer bottleneck:** `.ga-reveal` defaulted to `opacity: 1` with `@keyframes ga-rise` animating `opacity: 1 -> 1` over an `8px` shift. Simultaneously, initial `IntersectionObserver` handling left `inCountAtTop: 0` of `32` reveals (`4` after scroll) and interleaved `getBoundingClientRect()` / `setAttribute` DOM reads/writes, triggering a `205ms` forced reflow and a `425ms` main-thread long task when combined with `content-visibility: auto`.
3. **Washed-out grid contrast & missing product-grade motion primitives:** `.ga-grid-background::after` used a center radial gradient that washed out hero grid lines, and key product surfaces lacked orthogonal vertical light trails, glowing grid intersection nodes, ambient headline aura, staggered hero sequencing, GPU sliding tab indicators, bar-chart growth animation, Pro plan conic perimeter border beam, smooth FAQ chevron rotation, and smooth mobile navigation drawer expansion.

---

## 2. Applied Frontend Engineering Disciplines

- **Creative Frontend & Motion Architecture:** Layered pure-CSS GPU compositor animations (`transform`, `opacity`), `@keyframes` sequences, and CSS custom-property transforms for continuous motion while keeping frame-0 readability intact.
- **React & Next.js Performance Engineering:** Zero additional runtime animation packages; `content-visibility: auto` on below-the-fold sections; batched single-pass `IntersectionObserver` avoiding layout thrashing; skipping scroll geometry reads when `scrollY <= 36`; stationary interactive `<a>` hit targets paired with `rAF`-throttled inner label translation.
- **Accessibility & Multi-Theme Parity:** Preserved full `prefers-reduced-motion: reduce` disables, manual `.ga-motion-paused` pause states, `tabIndex` and `aria-hidden` synchronization on the always-mounted mobile drawer, and dual-theme contrast calibration across `obsidian-ember` and `titanium-chalk`.

---

## 3. Technologies and Dependencies Used

| Layer | Choice | Notes |
| --- | --- | --- |
| Framework & Runtime | Next.js `16.3.0`, React `19.2.8`, TypeScript | Reused existing `v2/` stack (`v2/package.json`) |
| Styling & Icons | Tailwind CSS `^4`, `lucide-react` `^1.31.0`, scoped `gymapra-landing.css` | No `framer-motion` / `motion` or heavy WebGL/GSAP libraries added (`0` new dependencies) |
| Continuous Decorative Motion | CSS `transform` / `opacity` keyframes & SVG elements | Grid drift, light beams, nodes, aura, conic Pro border beam, migration pulse particles |
| Scroll & Pointer Motion | Batched `IntersectionObserver` + `requestAnimationFrame` CSS vars (`--tilt-x`, `--tilt-y`, `--spot-x`, `--spot-y`) | Avoids React re-renders during scroll or pointer movement |

---

## 4. Files Modified

| File | Size | Role in Batch 01-B.1 |
| --- | --- | --- |
| `v2/components/landing/gymapra-landing.css` | `71,562` bytes | Smooth scroll under `prefers-reduced-motion: no-preference`; floating navbar shadows; 6-step hero stagger; dual-theme grid contrast (`obsidian-ember` & `titanium-chalk`); orthogonal trails & intersection nodes; GPU conic `ga-spin-beam`; progressive `.ga-reveal[data-reveal-pending="true"]` -> `.ga-in`; `content-visibility: auto`; mobile grid/beam/connector motion preservation; reduced-motion & paused resets |
| `v2/components/landing/landing-chrome.tsx` | `15,156` bytes | Batched single-pass `IntersectionObserver` eliminating forced reflow; scroll listener skipping geometry reads at `y <= 36`; `MagneticActionLink` translating inner `.ga-btn-inner` (`rAF`, desktop `hover: hover` & `pointer: fine` only) with stationary anchor hit box; `SpotlightFeatureArticle` `--tilt-x`/`--tilt-y` (`±1.4deg`) + `--spot-x`/`--spot-y` |
| `v2/components/landing/landing-sections.tsx` | `25,795` bytes | Hero `.ga-hero-aura`, `.ga-trail-v1`, `.ga-trail-v2`, `.ga-grid-node-1`, `.ga-grid-node-2`; Quick Migration dual pulse particles (`<i>` + `<em />`); `<LandingMiniBars />` inside Dashboard & Reports Bento card; `.ga-final-beam` in Final CTA |
| `v2/components/landing/landing-interactive-demo.tsx` | `29,356` bytes | GPU-translated `.ga-side-indicator`, `.ga-mobile-tab-indicator`, `.ga-profile-tab-indicator`; removed full-container `key` remount on `.ga-demo-content`; staggered `--kpi-i` KPI entrances; integrated `LandingMiniBars`; `.ga-message` transition across `English` / `Hindi` / `Marathi`; `.ga-check-pop` confirmation on Attendance check-in |
| `v2/components/landing/landing-charts.tsx` | `3,023` bytes | Preserved `LandingChart` and added `LandingMiniBars` (`7`-day `scaleY` bar growth chart with staggered `--bar-delay`) |
| `v2/components/landing/landing-navbar.tsx` | `3,807` bytes | Smooth floating compact blur header and always-mounted `.ga-mobile-drawer` accordion (`grid-template-rows: 0fr -> 1fr`, `opacity`, `tabIndex` & `aria-hidden` guarded when closed) |
| `v2/components/landing/landing-faq.tsx` | `1,255` bytes | Replaced instant `<X>` icon swap with `<ChevronDown className="ga-faq-chevron">` rotating smoothly `180deg` on `open` |
| `v2/components/auth/auth-theme-toggle.tsx` | `2,332` bytes | Overlapping `.dark`-driven rotate + scale + opacity Sun/Moon transition; mutually exclusive positioning classes (`"fixed top-3.5 right-3.5 sm:top-5 sm:right-5 z-40"` for `placement === "viewport"`, `"relative"` only when `placement === "inline"`) preventing Tailwind v4 class collision |
| `v2/tests/e2e/landing-and-navigation.spec.ts` | — | Added Test 10 quantitatively verifying live transforms, stationary magnetic hit boxes, Bento spotlight/tilt, Pro `::before` rotation, FAQ chevron, mobile drawer, mobile motion, and `reducedMotion: "reduce"` |

---

## 5. Animation Inventory by Section

- **Hero & Technical Grid (`landing-sections.tsx`, `gymapra-landing.css`):** Diagonal `.ga-grid-drift` background + horizontal `.ga-grid-trail`, orthogonal vertical trails (`.ga-trail-v1`, `.ga-trail-v2`), glowing grid intersections (`.ga-grid-node-1`, `.ga-grid-node-2`), ambient `.ga-hero-aura`, calibrated radial edge fade `.ga-grid-background::after`, and 6-step entrance stagger (`ga-kicker`, `line-1`, `line-2`, `p`, `actions`, `trust`, `demo-wrap`) starting with frame-0 readable opacity.
- **Navbar, Mobile Drawer & Theme Toggle (`landing-navbar.tsx`, `auth-theme-toggle.tsx`):** Scroll-morphing compact frosted header; always-mounted `.ga-mobile-drawer` animating `grid-template-rows: 0fr -> 1fr` and `opacity`; rotating/scaling Sun/Moon icon swap in `auth-theme-toggle.tsx`.
- **Interactive Controls & Cards (`landing-chrome.tsx`):** `MagneticActionLink` subtly offsets inner `.ga-btn-inner` while keeping the `<a>` click target stationary; `SpotlightFeatureArticle` applies pointer radial spotlight (`--spot-x`, `--spot-y`) plus subtle `±1.4deg` card tilt (`--tilt-x`, `--tilt-y`).
- **4-Tab Interactive Product Showcase (`landing-interactive-demo.tsx`, `landing-charts.tsx`):** Shared GPU sliding tab indicators for desktop sidebar (`.ga-side-indicator`), mobile 4-column tab bar (`.ga-mobile-tab-indicator`), and Member Profile sub-tabs (`.ga-profile-tab-indicator`, `Overview` / `Payments` / `Attendance`); staggered `--kpi-i` cards; `LandingMiniBars` `scaleY` bars with `--bar-delay`; `.ga-message` transition on `English` / `Hindi` / `Marathi` selector; `.ga-check-pop` feedback on Attendance check-in without remounting `.ga-demo-content`.
- **Quick Migration & Bento Analytics (`landing-sections.tsx`):** Dual data-flow pulse particles (`<i>` + `<em />`) along Quick Migration connectors (retained vertically under `max-width: 650px`) and `<LandingMiniBars />` inside the Dashboard & Reports Bento card.
- **Pricing, FAQ & Final CTA (`landing-sections.tsx`, `landing-faq.tsx`, `gymapra-landing.css`):** Conic-gradient Pro plan perimeter border beam (`ga-spin-beam`, verified via Pro `::before` rotation), `<ChevronDown className="ga-faq-chevron">` `180deg` open/close rotation, and `.ga-final-beam` accent in Final CTA.
- **Scroll Reveals (`landing-chrome.tsx`, `gymapra-landing.css`):** Progressive `.ga-reveal[data-reveal-pending="true"]` transitioning cleanly to `.ga-in` via batched `IntersectionObserver`.

---

## 6. Desktop and Mobile Visual Recordings & Motion Verification

Playwright verification against production `next start -p 3003` (`verify-b11-prod.mjs`) recorded full motion videos in the session scratch folder:

- `C:\Users\Arc\.gemini\antigravity\brain\eafc90cf-554a-4290-bd47-a2f4bd235824\scratch\batch-01b1-recordings\desktop-obsidian-ember-motion.webm` (`1,147,551` bytes)
- `C:\Users\Arc\.gemini\antigravity\brain\eafc90cf-554a-4290-bd47-a2f4bd235824\scratch\batch-01b1-recordings\desktop-titanium-chalk-motion.webm` (`1,261,693` bytes)
- `C:\Users\Arc\.gemini\antigravity\brain\eafc90cf-554a-4290-bd47-a2f4bd235824\scratch\batch-01b1-recordings\mobile-obsidian-ember-motion.webm` (`836,537` bytes)

Test 10 in `v2/tests/e2e/landing-and-navigation.spec.ts` quantitatively confirmed computed `transform` deltas across timestamps for hero grid drift, Pro `::before` perimeter beam rotation, sliding showcase tab indicators, FAQ chevron state, mobile drawer animation, stationary magnetic `<a>` hit boxes, and mobile grid/tab motion across all `8` tested viewports (`1920`, `1440`, `1366`, `1024`, `768`, `390`, `360`, `320px`).

---

## 7. Both Public Themes Verification

- **`obsidian-ember` (dark) & `titanium-chalk` (light):** Grid line opacities were tuned separately per theme (`rgba(255,101,0,0.22)` dark, `rgba(24,24,27,0.13)` light).
- Inspected screenshots (`landing-hero-obsidian-ember-1440.png`, `landing-hero-titanium-chalk-1440.png`, `landing-pricing-obsidian-ember-1440.png`, and `landing-hero-obsidian-ember-390.png`) confirm clearly visible grids, orthogonal trails, intersection nodes, glowing Pro perimeter beam, readable typography, and zero horizontal overflow on desktop and mobile.

---

## 8. Reduced-Motion Verification

- `prefers-reduced-motion: reduce` and `.ga-motion-paused` rules stop continuous decorative animations (`ga-grid-drift`, trails, beams, nodes) while keeping all sections, cards, and interactive states immediately visible and functional (`ga-hero-away` / `ga-hidden` handled cleanly).
- Verified directly in Playwright Test 10 using `reducedMotion: "reduce"`.

---

## 9. Production Lighthouse Measurements (`http://localhost:3003`)

| Profile | Performance | Accessibility | Best Practices | SEO | Key Metrics |
| --- | --- | --- | --- | --- | --- |
| **Desktop (`--preset=desktop`)** | **100** | **100** | **100** | **100** | `FCP: 0.3s`, `LCP: 0.3s`, `TBT: 0ms`, `CLS: 0`, `SI: 0.6s` |
| **Mobile (4x CPU throttle)** | **94** *(up from 86 baseline)* | **100** | **100** | **100** | `FCP: 1.1s`, `LCP: 1.1s`, `TBT: 280ms` *(down from 540ms baseline)*, `CLS: 0`, `SI: 1.4s` |

Mobile main-thread attribution improved substantially (`forced-reflow-insight` eliminated; `TBT` dropped from `540ms` to `280ms`), with remaining Mobile main-thread time concentrated in `styleLayout: 1253.5ms`, `scriptEvaluation: 501.1ms`, and `render-blocking-insight: 300ms`.

---

## 10. Bundle Size Impact

- **Additional npm packages:** `0` (`0` new animation runtime libraries installed).
- **Source footprint of refined landing/toggle modules:** `gymapra-landing.css` (`71,562` bytes), `landing-interactive-demo.tsx` (`29,356` bytes), `landing-sections.tsx` (`25,795` bytes), `landing-chrome.tsx` (`15,156` bytes), `landing-navbar.tsx` (`3,807` bytes), `landing-charts.tsx` (`3,023` bytes), `auth-theme-toggle.tsx` (`2,332` bytes), `landing-faq.tsx` (`1,255` bytes), `landing-brand.tsx` (`855` bytes).
- **Measured cold production `/` transfer payload:** `totalBytes: 1,365,851` (`jsBytes: 946,112`, `cssBytes: 232,342`).

---

## 11. Verification Summary (All Run After Final Code Edits)

- **ESLint (`--max-warnings 0` on touched landing, auth toggle, and test files):** **Passed (`exit 0`, `0` errors, `0` warnings)**.
- **TypeScript (`npm run typecheck`):** **Passed (`exit 0`, `0` errors across `v2/`)**.
- **Production Build (`npm run build`):** **Passed (`exit 0`, Next.js `16.3.0`)**.
- **Playwright E2E (`npx playwright test tests/e2e/landing-and-navigation.spec.ts` on `next start -p 3003`):** **10 / 10 passed (`35.9s`)**, zero console or page errors.
- **Vitest Unit Suite (`npm run test:unit`):** **44 / 46 files passed (`378 / 382` tests passed)**, including `landing-ui.test.ts` (`2/2`), `auth-themes.test.ts` (`5/5`), and `company-contact.test.ts` (`5/5`). The `4` failures are pre-existing/scope-external:
  - `tests/unit/pwa-manifest.test.ts:90` (`exports viewport restricting pinch-zoom on mobile inputs`) — expects `viewport.maximumScale` to be `1` (`Received: undefined`), following the intentional Batch 01-B removal of `maximumScale: 1` from `v2/app/layout.tsx` required for Lighthouse `100` Accessibility.
  - `tests/unit/setup-onboarding-modal.test.ts:28,49,64` (`3` failures) — `createPortal` SSR assertions returning empty HTML outside the landing scope.

---

## 12. Remaining Limitations and Blockers

1. **Mobile TBT (`280ms` vs `200ms` aspirational target):** Simulated Moto G4 4x throttling yields `280ms` TBT (`Mobile Perf 94`) due to Next.js/Tailwind shared bundle evaluation (`scriptEvaluation: 501.1ms`, `styleLayout: 1253.5ms`, `render-blocking-insight: 300ms`). Meeting `<= 200ms` strictly under 4x throttling would require deeper global Tailwind/root-layout code splitting beyond landing scope.
2. **Existing Unit Test Tension (`pwa-manifest.test.ts:90` & `setup-onboarding-modal.test.ts`):** `pwa-manifest.test.ts` asserts `maximumScale: 1` which conflicts directly with Lighthouse's `meta-viewport` Accessibility rule (`100` A11y); `setup-onboarding-modal.test.ts` has `3` pre-existing portal SSR failures. Left untouched as outside Batch 01-B.1 landing scope.
3. **Previously Documented Launch Blockers:** Legal/content routes (e.g., `/privacy`, `/terms`) and broader operational module work noted in prior release tracking remain separate from this landing motion batch.
