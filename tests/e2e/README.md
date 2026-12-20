# GymApra E2E Test Compatibility Status

All Playwright runs in `tests/e2e/` use `playwright.config.ts`, which boots an isolated Next.js server (`tests/e2e/server.js` on `127.0.0.1:3218`) with `tests/smoke/network.cjs` blocking outbound `/auth/v1/(signup|invite|recover|otp)` requests from the Next server.

## Compatible Spec

- `tests/e2e/landing-and-navigation.spec.ts` — Compatible with `GYMAPRA_E2E_OFFLINE=1` (uses `tests/e2e/fixtures.ts` browser-side external-origin blocking and mocks `**/auth/v1/recover**` locally).

## Incompatible Legacy Specs (Quarantined)

The six specs below are **incompatible with the isolated runner** because they submit `signupOwnerAction` via `/signup` (blocked by `network.cjs` on `/auth/v1/signup`), and two also exercise disabled member portal invite/claim routes. Their source files and test assertions are preserved untouched without silent skips or weakened network isolation.

| Legacy Spec | Blocking Dependency | Active Coverage / Replacement |
| --- | --- | --- |
| `signup-and-onboarding.spec.ts` | Server `/auth/v1/signup` | `SMK-01` (`tests/smoke/workflows.spec.ts`) + manual email signup/verification |
| `cross-tenant-security.spec.ts` | Server `/auth/v1/signup` & disabled member claim | `SMK-11`, `SMK-12`, `final-sec-p1-hosted.mjs` |
| `member-portal-claim.spec.ts` | Server `/auth/v1/signup` & disabled member claim | `SMK-12` (disabled state) & `final-sec-p1-local.mjs` / `final-sec-p1-hosted.mjs` |
| `memberships-and-branch-context.spec.ts` | Server `/auth/v1/signup` | `SMK-02`, `SMK-04`, `SMK-08` |
| `quick-migration.spec.ts` | Server `/auth/v1/signup` | `tests/unit/quick-migration-spreadsheet.test.ts` + `final-b-staging.mjs` |
| `staff-invitation-lifecycle.spec.ts` | Server `/auth/v1/signup` | `SMK-09` (`tests/smoke/workflows.spec.ts`) |

## Manual Verification Retained

Live Supabase Auth email delivery for owner signup confirmation, forgot-password email links, and staff email verification remains a **manual release check** outside automated Playwright isolation.
