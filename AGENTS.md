<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->


# Engineering Rules

## Think Before Coding
Understand the problem and inspect relevant code.
Find the root cause, not just the symptom.
Never guess when evidence is available.
Ask only when a consequential decision is blocked.

## Simplicity First
Implement the smallest correct solution.
Reuse existing code, architecture, and dependencies.
Avoid speculative features and unnecessary abstractions.

## Surgical Changes
Modify only what the task requires.
Preserve working functionality and user changes.
Do not refactor unrelated code or weaken security.

## Goal-Driven Execution
Define success, implement, verify, and stop.
Fix root causes instead of applying temporary patches.
Never hide errors or fabricate verification results.

## Resource Efficiency

- Use the smallest investigation necessary to complete the assigned task correctly.
- Search for relevant symbols and files before reading large components. Read targeted sections instead of entire files where sufficient.
- Reuse existing findings, test results and project context. Do not repeat completed investigations without new evidence.
- Match reasoning depth and verification scope to task complexity and risk.
- For routine UI changes, avoid repository-wide audits, architecture reviews and extensive planning.
- Modify only assigned files. During parallel work, do not modify shared files without approval.
- Run targeted verification first. Reserve full builds, repository-wide tests and exhaustive browser checks for batch completion or when explicitly required.
- Do not repeatedly run failed commands without identifying and addressing the cause.
- Use subagents only when their independent work provides substantial value.
- Do not create unnecessary reports, temporary scripts, prototypes, documentation or skills.
- Keep progress updates and final reports concise: changes, verification, blockers and untested behavior.
- Stop when the acceptance criteria are satisfied. Do not pursue unrelated improvements.
- If interrupted, provide a concise checkpoint so another session can resume without repeating the investigation.

Minimize total effort, including rework. Never sacrifice correctness, security or necessary verification to save credits.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
