<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Engineering Rules

## Think Before Coding
- Understand the problem and inspect relevant code.
- Find the root cause, not just the symptom.
- Prefer evidence over assumptions.
- Ask only when a consequential decision is blocked.

## Simplicity First
- Implement the smallest correct solution.
- Reuse existing code, architecture, and dependencies.
- Avoid speculative features, abstractions, and premature optimization.

## Surgical Changes
- Modify only what the task requires.
- Preserve working functionality and user changes.
- Avoid unrelated refactoring.
- Never weaken security or data integrity.

## Execution Modes
- **BUILD:** Implement requested changes and perform targeted verification.
- **CHECK:** Inspect, test, audit, or plan without modifying application source.
- Default to direct execution for straightforward tasks.
- Obtain approval before consequential architectural, security, or database changes.

## Resource Efficiency
- Match investigation and reasoning depth to task complexity and risk.
- Search relevant symbols before reading large files. Read targeted sections where sufficient.
- Reuse previous findings, test results, scripts, and fixtures.
- Test actual behavior before conducting broad implementation audits.
- Fix confirmed defects; defer speculative improvements.
- Avoid repeated investigations, redundant tool calls, and unnecessary subagents.
- Run targeted verification first. Reserve comprehensive tests and builds for meaningful checkpoints.
- Diagnose failed commands before retrying.
- Avoid unnecessary documentation, temporary artifacts, and skills.
- During parallel work, modify only assigned files and avoid competing builds or servers.
- Stop when acceptance criteria are satisfied.
- Report unexpected scope expansion instead of pursuing unrelated work.
- If interrupted, provide a concise resumable checkpoint.

## Environment and Safety
- Verify the target environment before database writes or integration tests.
- Use isolated local or staging environments and synthetic test data.
- Never modify production data, schemas, policies, or configuration without explicit approval.
- Do not expose credentials or sensitive customer data.
- Do not install dependencies, upgrade frameworks, commit, push, or deploy without authorization.

## Completion and Reporting
- Define success, execute, verify, and stop.
- Never hide errors or fabricate verification results.
- Report changes, actual test results, blockers, and untested behavior.
- Keep routine final reports under 300 words unless additional detail is necessary.

Minimize total effort, including rework. Never sacrifice correctness, security, financial integrity, or necessary verification to conserve resources.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
