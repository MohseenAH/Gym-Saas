# GymApra V2 — Manual Owner Acceptance Checklist (Launch Scope)

Automated smoke tests (`tests/smoke/owner-single-branch.spec.ts`) block outbound email/WhatsApp delivery and run on headless desktop viewports. Complete these manual checks before pilot onboarding:

## Three-day founder ledger

Use one newly approved, protected staging workspace, one Main branch and an operator-controlled test inbox. Record the workspace ID, branch ID, preview URL, build identifier and dates in IST. Use invented names and test contact details. Keep the same workspace for all three days. Automated OWN cases create separate disposable workspaces.

| Day | Owner workflow | Expected persisted result |
| --- | --- | --- |
| 1 · Desktop reception | Complete onboarding. Create a 30-day ₹1,000 plan. Enroll Asha Demo with ₹1,000 cash and Ravi Demo with ₹600 UPI. Open both receipts. Check in Asha twice. Create a ₹500 rent expense and edit it to ₹550. | Two members, two contracts, two receipts. Collected ₹1,600, known dues ₹400, expenses ₹550. One attendance row for Asha today. Ravi's receipt shows ₹600 received and ₹400 remaining. |
| 2 · Mobile reception | Collect Ravi's remaining ₹400. Double-tap Save once. Renew Asha early for the same plan, paid in full. Check Asha in using her current contract. Compare member ledger, follow-ups, reports and dashboard over a date range covering both days. | Four payments totaling ₹3,000, known dues ₹0, expenses ₹550. Asha's second contract starts the day after the first ends. Her current contract still admits her. One check-in today. Ravi has exactly two payments totaling ₹1,000. |
| 3 · Migration and recovery | Import Isha Demo with a ₹1,000 agreement, ₹600 opening paid and ₹400 opening dues. Import Dev Demo with blank historical amounts. Reload and inspect both members. Update gym phone, sign out and back in. Test password recovery below. | Four members. Collected cash/UPI still totals ₹3,000. Isha owes ₹400 and Dev shows unknown opening balance. The import creates zero payment receipts. Expenses still total ₹550. Verify the settings change persists. |

For the network check, take the browser offline immediately before saving a ₹100 collection against Isha. Restore connectivity and inspect her ledger before retrying. If a payment already exists, retain it. Otherwise retry once. Require exactly one new receipt for ₹100, ₹3,100 cumulative collections, ₹300 known dues for Isha and unchanged unknown history for Dev. Repeat receipt viewing on desktop and at 360–390 px. Preview WhatsApp sharing using a test contact and close before sending.

Record each discrepancy with date/time, device, browser, run or fixture ID, role, action, expected result, actual result and sanitized screenshot. Mark tenant disclosure, duplicate money or financial data loss **critical** and stop the run. Mark blocked onboarding, collection, attendance or recovery **high**. Mark incorrect nonfinancial displays **medium** and minor visual issues **low**. Retain evidence and hand the workspace IDs to the release operator for approved cleanup.

## 1. Signup & Email Verification
- [ ] Open `/signup` on a clean browser session and register a new owner with a real test inbox.
- [ ] Confirm verification email arrives via Supabase Auth / Resend SMTP and clicking the confirmation link signs in cleanly to `/onboarding` -> `/app/[gymId]/dashboard`.
- [ ] Confirm duplicate email signup returns a safe error message without leaking workspace data.

## 2. Password Recovery
- [ ] Open `/forgot-password`, enter the registered email, and submit.
- [ ] Confirm generic confirmation copy appears and recovery email arrives.
- [ ] Open the reset link in the same browser and in a separate browser/incognito window:
  - Same browser succeeds on `/reset-password` with an 8+ character password.
  - Separate browser PKCE link or expired/reused link shows the appropriate recovery error state without granting workspace access.
- [ ] Confirm global sign-out returns to `/login?notice=password_updated` and old password no longer works.

## 3. Mobile Responsiveness (360px–390px)
- [ ] Verify `/app/[gymId]/dashboard`: B-Inline mobile KPI cards show icon + label left, tabular value right, zero clipping or horizontal scroll.
- [ ] Verify `/app/[gymId]/members`, `/memberships`, `/payments`, `/attendance`, `/follow-ups`, `/expenses`, `/reports`, and `/settings`: bottom navigation never obscures modal footers (Add/Edit Member, Assign/Renew Plan, Record Payment, Undo Check-In, Quick Migration).

## 4. WhatsApp Follow-ups & Receipts
- [ ] On `/app/[gymId]/follow-ups`, click **WhatsApp** on an expiring or due member and verify `https://wa.me/91...` opens with the prefilled template (member name, gym name, due/expiry details) and logs the follow-up touch in Supabase.
- [ ] On `/app/[gymId]/members/[memberId]`, open a payment receipt and verify WhatsApp share / print layout renders cleanly with ₹ amounts, receipt ID, and remaining balance.
