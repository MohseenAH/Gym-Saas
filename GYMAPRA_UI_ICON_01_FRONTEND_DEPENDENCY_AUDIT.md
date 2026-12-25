# GymApra V2 — UI-ICON-01: Frontend Dependency & Icon Architecture Audit

**Branch:** `ui/prelaunch-refinement` (`06fdd44 redesign start`)  
**Target Directory:** `v2/`  
**Scope:** Strictly read-only architectural, dependency, accessibility, and browser layout audit (`0` files edited in application source, lockfiles, dependencies, or database).  

---

## 1. Complete Frontend Library Inventory (`package.json`, `package-lock.json`, `node_modules`)

Verification via `npm ls --depth=0 --json`, `v2/package.json`, `v2/package-lock.json`, and repository AST/import scanning confirms `21` declared packages (`11` `dependencies`, `10` `devDependencies`) plus `6` extraneous WASM helper packages inside `node_modules/` from image/bundler tooling.

### 1.1 Declared Dependencies (`v2/package.json`)

| Category | Package | Declared | Lockfile | Installed | Purpose & Actual Usage | Overlap / Status |
| --- | --- | --- | --- | --- | --- | --- |
| **Application Framework** | `next` | `16.3.0` | `16.3.0` | `16.3.0` | App Router, Server Actions, SSR/SC, `next/image`, `next/link`, Turbopack | Active core |
| **Application Framework** | `react` | `19.2.8` | `19.2.8` | `19.2.8` | UI runtime (`useState`, `useEffect`, `useSyncExternalStore`, portals) | Active core |
| **Application Framework** | `react-dom` | `19.2.8` | `19.2.8` | `19.2.8` | Client hydration & `createPortal` overlays | Active core |
| **Styling & Theme System** | `tailwindcss` | `^4` | `4.3.3` | `4.3.3` | CSS-first `@theme inline` tokens in `app/globals.css` + utility styling | Active core |
| **Styling & Theme System** | `@tailwindcss/postcss` | `^4` | `4.3.3` | `4.3.3` | PostCSS compiler plugin (`postcss.config.mjs`) | Active devDep |
| **Styling & Class Merging** | `clsx` | `^2.1.1` | `2.1.1` | `2.1.1` | Conditional class concatenation inside `cn()` (`lib/utils.ts`) | Active (`1` wrapper used app-wide) |
| **Styling & Class Merging** | `tailwind-merge` | `^3.0.2` | `3.7.0` | `3.7.0` | Conflict-free Tailwind class resolution inside `cn()` (`lib/utils.ts`) | Active (`1` wrapper) |
| **Icon Libraries** | `lucide-react` | `^1.31.0` | `1.47.0` | `1.47.0` | Primary functional stroke UI icon set (`optimizePackageImports` enabled in `next.config.ts`) | **Sole external icon library** (`84` files, `118` unique icons, `759` named refs) |
| **Forms & Validation** | `zod` | `^4.4.3` | `4.6.5` | `4.6.5` | Client & Server Action schema validation (`16` files across `app/`, `lib/actions/`, `lib/validation/`) | Active core |
| **Data & File Import/Export** | `fflate` | `^0.8.4` | `0.8.4` | `0.8.4` | Fast ZIP/XLSX worksheet generation (`lib/migration/spreadsheet.ts`) | Active (Quick Migration) |
| **Data & File Import/Export** | `read-excel-file` | `^9.3.28` | `9.3.28` | `9.3.28` | Client/server XLSX member import parsing (`lib/migration/spreadsheet.ts`) | Active (Quick Migration) |
| **Backend Auth / DB Client** | `@supabase/ssr` | `^0.12.4` | `0.12.7` | `0.12.7` | Cookie-backed Next.js client/server/middleware auth (`4` files in `lib/supabase/` + `app/auth/callback/route.ts`) | Active core |
| **Backend Auth / DB Client** | `@supabase/supabase-js` | `^2.112.3` | `2.116.0` | `2.116.0` | Typed Supabase client, RPCs, auth errors (`lib/actions/auth.ts`, `lib/auth/redirect.ts`) | Active core |
| **Frontend Testing / Tooling** | `@playwright/test` | `^1.63.0` | `1.63.0` | `1.63.0` | Browser E2E, visual viewport checks, live animation verification (`tests/e2e/`) | Active devDep |
| **Frontend Testing / Tooling** | `vitest` | `^5.0.1` | `5.0.1` | `5.0.1` | Unit & isolated integration suite (`tests/unit/`, `tests/integration/`) | Active devDep |
| **Lint & Type Safety** | `eslint` / `eslint-config-next` | `^9` / `16.3.0` | `9.39.5` / `16.3.0` | `9.39.5` / `16.3.0` | Static analysis & React/Next lint rules (`eslint.config.mjs`) | Active devDep |
| **Type Safety** | `typescript` | `^5` | `5.9.3` | `5.9.3` | Strict typechecking (`tsconfig.json`) | Active devDep |
| **Type Definitions** | `@types/node`, `@types/react`, `@types/react-dom` | `^22.20.4`, `^19`, `^19` | `22.20.4`, `19.3.0`, `19.3.0` | `22.20.4`, `19.3.0`, `19.3.0` | Ambient TypeScript definitions | Active devDeps |

*Note on extraneous `node_modules` entries:* `npm ls --depth=0` reports `@emnapi/core@1.10.0`, `@emnapi/runtime@1.11.3`, `@emnapi/wasi-threads@1.2.1`, `@img/sharp-wasm32@0.35.4`, `@napi-rs/wasm-runtime@1.2.4`, and `@tybys/wasm-util@0.10.4` as extraneous (likely left behind from Next/sharp WASM installation). No direct app code imports them.

### 1.2 UI Subsystems Implemented In-House (No External Packages)

No `components.json` (shadcn CLI config) exists. Every category below uses lean in-house code instead of third-party packages:

- **UI Components & Accessibility Primitives:** No `@radix-ui/*` or `@headlessui/react`. Custom components in `components/ui/` (`kpi-card.tsx`, `expandable-member-card.tsx`, `filter-pill-bar.tsx`, `gymapra-logo.tsx`, `brand-icons.tsx`) plus feature dialogs (`ResponsiveMemberDialog` in `components/members/member-form-primitives.tsx`). **Gap:** no shared `Button`, `Badge`, or `Dialog` UI primitive exists in `components/ui/`.
- **Animation & Motion:** No `framer-motion`, `motion`, or `gsap`. Uses pure CSS keyframes, GPU transforms, `requestAnimationFrame` CSS vars, and batched `IntersectionObserver` (`components/landing/landing-chrome.tsx`, `gymapra-landing.css`).
- **Charts & Data Visualization:** No `recharts` or `chart.js`. Uses custom responsive inline `<svg>` charts in `expense-charts.tsx`, `report-charts.tsx`, `landing-charts.tsx`, `reports-overview-client.tsx`, `financial-reports-client.tsx`, `memberships-client.tsx`, and `payments-ledger-client.tsx`.
- **Toasts, Tables & Date Utilities:** Inline state banners/toasts, custom responsive tables/card grids, and `Intl.DateTimeFormat(..., { timeZone: "Asia/Kolkata" })` in `lib/utils.ts` (zero `sonner`, `@tanstack/react-table`, or `date-fns`).

---

## 2. Installed Icon Libraries, Local SVGs & Usage Counts

| Source Type | Status in `v2/` | Exact Usage Scope |
| --- | --- | --- |
| **`lucide-react@1.47.0`** | **Installed & Active** | `84` files across `app/`, `components/`, `lib/navigation/app-nav.ts`; **`118` unique icon symbols**; **`759` total named import references**; **`935` JSX `<Icon />` renders** (approx. counting non-chart SVG components). Top icons: `Loader2` (`31` files), `CheckCircle2` (`25`), `X` (`25`), `Calendar` (`23`), `ChevronRight` (`22`), `Check` (`22`), `AlertTriangle` (`21`), `Building2` (`21`), `ArrowRight` (`20`), `Phone` (`19`), `Users` (`19`), `Clock` (`19`). |
| **`components/ui/brand-icons.tsx`** | **Local React SVGs** | Exports `WhatsAppIcon` (imported by `15` component files) and `GmailIcon` (**imported by `0` files** — leftover after invite screen removed its Gmail share button, `invite-staff-modal.tsx:483`). |
| **Local SVG Logos (`public/brand/*`)** | **Local Static Files** | `gymapra-logo.svg` (`2,911 B`), `gymapra-logo-light.svg` (`2,911 B`), `gymapra-logo-black-bg.svg` (`2,958 B`), `gymapra-symbol.svg` (`1,279 B`). Rendered via **3 duplicate brand components**: `GymApraLogo` (`ui/gymapra-logo.tsx`), `AuthBrandMark` (`auth/auth-primitives.tsx`), and `LandingBrand` (`landing/landing-brand.tsx`). |
| **Inline `<svg>` in App Code** | **Custom Minimal** | `1` non-chart inline `<svg>` in `app/select-workspace/page.tsx`; `11` inline `<svg>` charts across `expense-charts.tsx`, `report-charts.tsx`, `landing-charts.tsx`, `reports-overview-client.tsx`, `financial-reports-client.tsx`, `memberships-client.tsx`, `payments-ledger-client.tsx`. |
| **`react-icons`, `simple-icons`, `@radix-ui/react-icons`, `@heroicons/react`, `@phosphor-icons/react`, `@tabler/icons-react`, Font Awesome, Iconify, Material** | **Not Installed** | `0` imports across repository (`package.json`, `app/`, `components/`, `lib/`). |
| **External Icon CDNs** | **None** | `0` CDN `<link>` / `<script>` references. |
| **Emoji Icons** | **Present in Workspace Selector** | `18` code matches total: `15` are WhatsApp message template / receipt share / API confirmation strings; **`2` visible UI chrome badges** in `app/select-workspace/page.tsx:208,285` (`"👑 Owner"`, `"👤 Role"`, `"👤 Member"`). |

---

## 3. Existing Icon Architecture Summary

Icons are decentralized. Navigation defines a clean config contract in `lib/navigation/app-nav.ts` (`AppNavIcon = ComponentType<{ className?: string; style?: CSSProperties; strokeWidth?: number }>`), consumed uniformly by `sidebar.tsx`, `mobile-bottom-nav.tsx`, `mobile-more-menu.tsx`, and `shell-controls.tsx`. Outside navigation, `components/ui/` exposes only `brand-icons.tsx` and `gymapra-logo.tsx` without a shared `Button`, `Icon`, or `AlertBanner` primitive, forcing all operational pages, modals, and auth forms to pass arbitrary Tailwind size, color, stroke, and flex-gap classes per call site.

---

## 4. Exact Root Cause of the Contact-Dialog Icon Issue

Measured directly in headless Chromium (`1440x900`) against live `http://localhost:3001` on `#services -> Quote your budget` -> `[role="dialog"]` (`components/landing/landing-chrome.tsx:294-307` + `components/landing/gymapra-landing.css:292-322`):

| Measured Property | `Call GymApra (+91 91564 13365)` | `WhatsApp GymApra` |
| --- | --- | --- |
| Classes | `ga-btn ga-btn-secondary` | `ga-btn ga-btn-whatsapp` |
| `hasBtnInner` (`.ga-btn-inner`) | `false` | `false` |
| Computed `display` / `gap` / `columnGap` | `flex` / `normal` (`0px`) / `normal` (`0px`) | `flex` / `normal` (`0px`) / `normal` (`0px`) |
| `svgRect.right` vs `textNodes[0].rect.left` | `618.5` vs `618.5` (**`0px` gap**) | `660.5` vs `660.5` (**`0px` gap**) |
| Rendered SVG Icon | `lucide lucide-phone` (`18x18`) | **`lucide lucide-message-square`** (wrong generic chat icon) |

### Contributing Defects Identified

1. **Missing `gap` on `.ga-site .ga-btn`:** In `components/landing/gymapra-landing.css`, `gap: 9px` exists **only** on `.ga-btn-inner` (`line 318`), not on `.ga-btn` itself (`lines 292-311`). Any `.ga-btn` element lacking a `.ga-btn-inner` wrapper (both dialog buttons in `landing-chrome.tsx:294-307`, previously mobile nav CTAs) collapses to `gap: normal` (`0px`), gluing the SVG right against `"Call GymApra"` and `"WhatsApp GymApra"`.
2. **Wrong WhatsApp icon import:** `landing-chrome.tsx` imports `MessageSquare` from `lucide-react` instead of `WhatsAppIcon` from `@/components/ui/brand-icons`.
3. **Global `.ga-btn:hover svg` directional shift:** `gymapra-landing.css` applies `transform: translateX(3.5px)` to **all** `svg` children inside `.ga-btn:hover`. Leading icons (such as `Play` on `"Explore live demo"` or `Phone` / `WhatsAppIcon` on contact CTAs) slide **rightward into the button text** instead of sliding only trailing forward arrows (`ArrowRight` / `ChevronRight`).

---

## 5. Application-Wide Icon Inconsistency Findings

Auditing `84` icon-importing files across all `20` listed routes/surfaces surfaced `7` systemic inconsistencies:

### 5.1 Brand Fragmentation (`WhatsApp` Represented by 3 Icons)

- **`WhatsAppIcon` (`components/ui/brand-icons.tsx`):** Used in `15` components (`expandable-member-card.tsx`, `follow-ups-client.tsx`, `help-support-modal.tsx`, `setup-onboarding-modal.tsx`, `receipt-modal.tsx`, `record-payment-modal.tsx`, `payments-ledger-client.tsx`, `member-profile-sections.tsx`, `quick-enroll-modal.tsx`, `edit-member-modal.tsx`, `branch-form-dialog.tsx`, `invite-staff-modal.tsx`, `expiring-soon-alerts.tsx`, `reports-view-client.tsx`, `settings-view-client.tsx`).
- **`MessageSquare` (wrong):** `components/landing/landing-chrome.tsx:305` (Contact Dialog `"WhatsApp GymApra"`) and `components/landing/landing-interactive-demo.tsx:85` (`Follow-ups` demo tab).
- **`MessageCircle` (wrong):** `components/dashboard/dashboard-view-client.tsx:915` (`"WhatsApp support"` in Assisted Onboarding) and `components/members/bulk-import-modal.tsx:1379` (`"WhatsApp"` in Quick Migration assistance).

### 5.2 Missing `shrink-0` Flex Protection (`593 / 935` Non-Landing SVG Renders — `63.4%`)

Over half of inline Lucide/brand SVG renders outside landing lack `shrink-0` (e.g., `app/app/[gymId]/staff/client.tsx:503,514,524,834`, `dashboard/error.tsx`, `notices/page.tsx`, `forgot-password/page.tsx`, `dashboard-view-client.tsx:906,915`, `bulk-import-modal.tsx:1370,1379`). Inside flex buttons/banners with long strings or narrow mobile widths (`320–390px`), `flex-shrink: 1` squashes icons horizontally.

### 5.3 Fragmented Sizing Tokens & Mixed Units

Observed size classes/props across JSX show `25+` distinct patterns:
- Standard scale mix: `w-4 h-4` (`369`), `w-3.5 h-3.5` (`284`), `w-5 h-5` (`60`), `w-3 h-3` (`47`), `h-4 w-4` (`17`), `w-6 h-6` (`12`)
- Raw Lucide numeric `size={...}` props (`94+` landing/demo instances: `12`, `13`, `14`, `15`, `16`, `17`, `18`, `20`, `22`, `24`, `26`, `28`, `40`)
- Arbitrary pixel sizes: `w-[15px] h-[15px]` (`expandable-member-card.tsx`), `w-[17px] h-[17px]` (`topbar.tsx`), `w-[21px] h-[21px]` (`shell-controls.tsx`), `w-[22px] h-[22px]` (`topbar.tsx`, `forgot-password/page.tsx`).

### 5.4 Stroke-Width & Fill-vs-Stroke Weight Mismatch

- Most operational routes rely on Lucide default `strokeWidth={2}`, whereas App Shell (`sidebar.tsx`, `topbar.tsx`, `mobile-bottom-nav.tsx`, `shell-controls.tsx`, `workspace-plan-card.tsx`) mixes `1.75`, `1.8`, `1.85`, `1.9`, `2`, and `2.2`, and `setup-onboarding-modal.tsx:266` overrides `<X strokeWidth={2.25} />`.
- `WhatsAppIcon` (`fill="currentColor"`) carries slightly higher visual optical density than `2px` stroked `Phone` / `PhoneCall` siblings unless normalized (`14–16px` / `shrink-0`).

### 5.5 Hardcoded Icon Colors & Low-Contrast Brand Hexes

- Hardcoded Tailwind color utilities remain widespread across icons (`text-rose-500`: `26`, `text-amber-600`: `19`, `text-emerald-600`: `19`, `text-slate-400`: `18`, `text-[#25D366]`: `7` — bypassing `globals.css` semantic `--success`, `--warning`, `--destructive`, `--muted-foreground` tokens).
- Specifically, `WhatsAppIcon` uses **three competing styling schemes**: `text-[#25D366]` (`payments-ledger-client.tsx`, `receipt-modal.tsx`, `settings-view-client.tsx`, `branch-form-dialog.tsx`, `invite-staff-modal.tsx`), `text-success-foreground` (`edit-member-modal.tsx`, `quick-enroll-modal.tsx`, `expandable-member-card.tsx`), and solid green pill with `text-white` (`invite-staff-modal.tsx:507`, `landing-chrome.tsx`). Note `#25D366` directly on white cards (`Titanium Chalk` / `Glacier Frost`) yields ~`1.97:1` contrast (fails WCAG 3:1 UI component contrast).
- `app/select-workspace/page.tsx` uses hardcoded Glacier hex colors (`#2563EB`, `#64748B`, `#10243E`, `#94A3B8`) and emoji badges (`"👑 Owner"`, `"👤 Member"`).

### 5.6 Semantic & Structural Duplications

- **Call action:** `Phone` (`19` files, e.g. `expandable-member-card.tsx`, `landing-chrome.tsx`) vs `PhoneCall` (e.g. `dashboard-view-client.tsx`, `bulk-import-modal.tsx`, `lib/navigation/app-nav.ts`).
- **Confirmation check:** `Check` (`22`), `CheckCircle2` (`25`), `CheckCircle` (`1` duplicate alias).
- **Shield icon overload:** `ShieldCheck` represents Staff navigation (`app-nav.ts`), Role-based staff card (`landing-sections.tsx`), and verified security indicators.
- **Brand marks:** `GymApraLogo` (`ui/gymapra-logo.tsx`), `AuthBrandMark` (`auth/auth-primitives.tsx`), and `LandingBrand` (`landing/landing-brand.tsx`) each re-implement `<img src="/brand/gymapra-symbol.svg" />`.

### 5.7 Brand Audit Across External Platforms

| Brand | Actual Presence in `v2/` | Current Representation | Recommendation / Licensing & Brand Notes |
| --- | --- | --- | --- |
| **WhatsApp** | Primary live communication & support channel (`wa.me/919156413365`, member/receipt actions) | Split across `WhatsAppIcon` (`15` files), `MessageSquare` (`2` landing files), `MessageCircle` (`2` operational modals) | Standardize exclusively on `WhatsAppIcon` from `components/ui/brand-icons.tsx`. Compliant monochrome silhouette (`currentColor`); follows Meta/WhatsApp brand guidance when used as a recognizable action glyph on high-contrast surface (`#FFFFFF` on `#15803D` or `text-success-foreground` on `bg-success-bg`) without implying Meta partnership. |
| **Telephone** | Live `tel:` links & phone inputs | `Phone` (`19` files) + `PhoneCall` (e.g. `dashboard-view-client.tsx`, `bulk-import-modal.tsx`, `app-nav.ts`) | Standardize action buttons on `Phone` (consistent Lucide outline). Reserve `PhoneCall` or keep `Phone` consistently across Follow-ups/Onboarding. |
| **Email / Google (Gmail)** | Email+Password auth (`Email`); `GmailIcon` only in `brand-icons.tsx` (`0` active callers); UPI note mentions `GPay` in text; Google OAuth deferred to member portal | Lucide `Mail` (`13` active UI locations); `GmailIcon` orphaned | Keep Lucide `Mail` for email inputs/actions. Deprecate or remove unused `GmailIcon` unless Gmail-specific integration ships. Do **not** add Google OAuth badges before member portal launches. |
| **Instagram / Facebook / YouTube** | **Zero** integrations or social links in app/footer; Growth Services uses photography (`social-media-management.webp`) | N/A | Do **not** bundle unused social brand SVGs (avoids trademark clutter and dead JS). |
| **Meta** | Text reference `"Meta Ads Management"` in Growth Services | Photography + `BarChart3` (`18px`) metric icon | Keep current copy + `BarChart3`; do not display Meta corporate logo without verified ad-partner authorization. |
| **UPI** | Payment method selector & ledger badge | Lucide `QrCode` | Appropriate neutral functional icon for UPI/QR scanning across all themes; zero trademark conflicts. |
| **Razorpay** | Upcoming `"Coming soon"` roadmap card + deferred payment adapter (`lib/adapters/payment-adapter.ts`) | Lucide `CreditCard` | Keep neutral `CreditCard` until live Razorpay gateway is activated. Do not render Razorpay logo for unlaunched billing. |

---

## 6. Recommended Functional and Brand Icon Strategy

Evaluation of Options A–D for GymApra V2:

| Option | Strategy | Bundle & Perf | Consistency & Maintainability | Verdict |
| --- | --- | --- | --- | --- |
| **A** | Retain `lucide-react` only; fix CSS/props | `0 KB` added | Fails WhatsApp brand distinction (`lucide-react` omits brand marks by policy) | Reject |
| **B** | **Retain `lucide-react@1.47.0` + standardize `components/ui/brand-icons.tsx` + lightweight spacing helpers / `.ga-btn` fix** | **`0 KB` added** (removes `MessageCircle`/`MessageSquare` misuses, can drop unused `GmailIcon`) | Unifies functional icons, preserves tree-shaking (`optimizePackageImports`), solves WhatsApp branding + contact button spacing centrally | **Recommended** |
| **C** | Add `react-icons` or `simple-icons` | Extra package (`10–50MB` install, higher bundler scan time) for a **single** active SVG (`WhatsAppIcon`) | Overkill when `WhatsAppIcon` already exists cleanly in `brand-icons.tsx` | Reject |
| **D** | Replace `lucide-react` (`84` files, `759` refs) | High churn, zero UX benefit | Breaks settled layouts/tests across all modules | Reject |

---

## 7. Proposed Unified Icon Design Standards

### 7.1 Sizing, Stroke & Spacing Scale

| Context | Icon Size (`Tailwind`) | `strokeWidth` | Icon-to-Text Gap | Shrink / Alignment |
| --- | --- | --- | --- | --- |
| Inline badge / table pill / compact meta | `w-3.5 h-3.5` (`14px`) | `2` (default) | `gap-1.5` (`6px`) | `shrink-0` inside `inline-flex items-center` |
| Standard button / input leading icon / card header | `w-4 h-4` (`16px`) | `2` (default) | `gap-2` (`8px`) | `shrink-0`; `aria-hidden="true"` on decorative icons |
| Landing / hero CTA buttons (`.ga-btn`) | `16px–18px` (`w-4 h-4` / `size={18}`) | `2` | `gap: 9px` on **`.ga-btn` itself** (not only `.ga-btn-inner`) | Leading icons stay stationary (`data-icon-role="trailing"` or `:last-child` arrow slides on hover) |
| Topbar / Sidebar nav item / Mobile nav | `w-4 h-4` (`16px`–`18px`) | `1.75` resting / `2` active | `gap-2.5` (`10px`) | `shrink-0` |
| Empty state / Dialog feature / Section badge | `w-5 h-5` (`20px`) or `w-6 h-6` (`24px`) | `1.75`–`2` | Inside fixed badge frame (`w-9 h-9` / `w-10 h-10`) | Centered via `grid place-items-center` |

### 7.2 Semantic Action Icon Map

| Action / Concept | Approved Icon | Color Token |
| --- | --- | --- |
| **WhatsApp Contact / Share** | `WhatsAppIcon` (`@/components/ui/brand-icons`) | `text-current` inside green CTA (`#15803D` + white text), `text-success-foreground` inside light/tinted badge (`bg-success-bg`) |
| **Call / Phone** | `Phone` (`lucide-react`) | `text-current` in CTAs, `text-muted-foreground` in passive metadata |
| **Email** | `Mail` (`lucide-react`) | `text-current` or `text-muted-foreground` |
| **Loading / Submitting** | `Loader2` (`lucide-react`) + `animate-spin motion-reduce:animate-none` | `text-current` |
| **Close Modal / Dismiss** | `X` (`lucide-react`) | `text-muted-foreground hover:text-foreground` (with `aria-label`) |
| **Add / Create Primary** | `Plus` (`lucide-react`) | `text-current` inside primary button |
| **Edit Record** | `Edit2` (`lucide-react`, already standard across `9` files) | `text-muted-foreground hover:text-foreground` |
| **Delete / Destructive** | `Trash2` (`lucide-react`) | `text-destructive-foreground` |
| **Success / Warning / Error / Info** | `CheckCircle2`, `AlertTriangle`, `AlertCircle`, `Info` | `text-success-foreground`, `text-warning-foreground`, `text-destructive-foreground`, `text-info-foreground` |
| **Role Badges (Workspace Switcher)** | `ShieldCheck` / `User` (instead of `"👑"` / `"👤"` emojis) | `text-info-foreground` / `text-success-foreground` |

---

## 8. Shared Component Improvement Opportunities

Fixing shared CSS and shared UI layers resolves recurring bugs centrally without rewriting `84` feature pages at once:

1. **Shared Landing Button Rule (`components/landing/gymapra-landing.css`):** Move `gap: 9px` onto `.ga-site .ga-btn` itself (instead of relying solely on `.ga-btn-inner`) so raw buttons/anchors never collapse to `0px` gap, and scope `.ga-btn:hover svg` horizontal slide exclusively to trailing arrows.
2. **Global Interactive SVG `shrink-0` Safeguard (`app/globals.css`):** Protect `button svg` / `a svg` with `flex-shrink: 0` (without affecting non-button chart SVGs) so narrow mobile flex layouts never squash icons across `593` existing unguarded renders.
3. **Optional Shared Brand Mark / Button Primitives (`components/ui/`):** Consolidate `GymApraLogo`, `AuthBrandMark`, and `LandingBrand` only when touched for maintenance, and remove unused `GmailIcon` from `components/ui/brand-icons.tsx`.

---

## 9. Implementation File Map

| Priority | File(s) | Targeted Refinement |
| --- | --- | --- |
| **P0 (Critical)** | `components/landing/gymapra-landing.css`, `components/landing/landing-chrome.tsx` | Add `gap: 9px` directly on `.ga-site .ga-btn`; scope hover `translateX(3.5px)` to trailing arrows only; replace `MessageSquare` with `WhatsAppIcon` on `"WhatsApp GymApra"` |
| **P0 (Brand)** | `components/landing/landing-interactive-demo.tsx`, `components/dashboard/dashboard-view-client.tsx`, `components/members/bulk-import-modal.tsx` | Replace `MessageSquare` / `MessageCircle` on WhatsApp tabs and `"WhatsApp"` support buttons with `WhatsAppIcon` + `shrink-0` |
| **P1 (Flex)** | `app/globals.css` | Add safe `button svg, a svg { flex-shrink: 0; }` base protection against narrow flex compression |
| **P1 (Contrast)** | `components/branches/branch-form-dialog.tsx`, `components/staff/invite-staff-modal.tsx`, `components/payments/payments-ledger-client.tsx`, `components/payments/receipt-modal.tsx`, `components/settings/settings-view-client.tsx` | Replace raw `text-[#25D366]` on light surfaces with semantic `text-success-foreground` |
| **P2 (Cleanup)** | `app/select-workspace/page.tsx`, `components/ui/brand-icons.tsx` | Replace `"👑"` / `"👤"` emoji badges with Lucide `ShieldCheck` / `User`; remove unused `GmailIcon` if unscheduled |

---

## 10. Dependency, Animation & Performance Implications

- **Zero new dependencies:** Stays `21` packages (`lucide-react` remains the only icon dependency, tree-shaken by Next.js `optimizePackageImports`).
- **Bundle savings:** Replacing `MessageCircle` / `MessageSquare` misuses with existing `WhatsAppIcon` reduces unique Lucide icons imported on Dashboard / Bulk Import; removing unused `GmailIcon` removes dead SVG path bytes.
- **Animation safety:** Scoping `.ga-btn:hover svg` transform cleanly preserves Batch 01-B.2 trailing arrow glide while fixing leading icon text overlap; no Framer Motion overhead added (`Lighthouse Desktop 100`, `Mobile 94` unaffected).

---

## 11. Required Verification & Regression Tests (When Implementation Is Approved)

1. **Computed Browser Assertions (Playwright):** Verify `.ga-contact-actions a.ga-btn` computed `columnGap`/`gap >= 8px` (`measuredGapPx >= 7px`), rendered `<svg>` in `"WhatsApp GymApra"` matches `WhatsAppIcon` (`viewBox="0 0 24 24"`, non-Lucide path), and hover keeps leading icon gap intact.
2. **Unit Assertions (`tests/unit/`):** Assert `WhatsAppIcon` is rendered on Landing Contact Dialog (`landing-ui.test.ts`), Dashboard Onboarding Help Bar (`dashboard-v3.test.ts`), and Bulk Import Migration Assistance (`bulk-import-v2.test.ts`), with `0` `MessageCircle`/`MessageSquare` fallback icons on WhatsApp CTAs.
3. **Multi-Theme Contrast & Build Checks:** Re-verify `eslint --max-warnings 0`, `tsc --noEmit`, `next build`, and contrast `>= 4.5:1` across all 4 authenticated themes + 2 public themes.

---

## 12. Decisions Requiring Owner Approval

1. **Approve Option B (`lucide-react` + `components/ui/brand-icons.tsx`):** Keep `lucide-react@1.47.0` as the sole external icon package without installing `react-icons` or `simple-icons`.
2. **WhatsApp Icon Color on Light Themes (`#25D366` vs `text-success-foreground`):** Approve replacing raw `text-[#25D366]` (`1.97:1` contrast on white backgrounds) with semantic `text-success-foreground` (`#15803D` light / `#4ADE80` dark) while keeping the solid green `#15803D` + white icon button on primary WhatsApp CTAs.
3. **Button-level `.ga-btn` Gap + Global Flex-Item `shrink-0` Scope:** Approve fixing `.ga-btn` gap directly in `gymapra-landing.css`, scoping hover arrow slide to trailing icons only, and adding safe `shrink-0` protection on interactive button/link Lucide icons globally instead of manually editing all `593` JSX tags.
4. **Cleanup Approval:** Approve removing orphaned `GmailIcon` from `brand-icons.tsx` and replacing `👑`/`👤` text emojis in `app/select-workspace/page.tsx` with Lucide `ShieldCheck`/`User` icons.
