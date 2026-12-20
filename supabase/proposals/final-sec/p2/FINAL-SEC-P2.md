# FINAL-SEC-P2 local review

**Local verification passed. Staging is not authorized.** Base `dae1c997062aa86bf43627383348913332b9b2c3` plus P1-R1 with SHA-256 `4AD8ABD54DDBF105FE65AF7DE3F09D3ED97F6561318A71A9F1E11BD76838960D`. The [audit](../FINAL-SEC-AUDIT.md) and [RPC inventory](../FINAL-SEC-RPC-MATRIX.md) describe the pre-P1 baseline.

## Scope and decisions

- **P2-A / F4b** removes authenticated EXECUTE on `create_owner_account(text,text,text)` and `create_owner_account_v2(text,text,text)`. The inner functions retain service rights and the verified owner-context call chain through `onboard_workspace_v1`.
- **P2-A / F6** removes service TRUNCATE, REFERENCES, TRIGGER and MAINTAIN on `public.storage_orphans`. CRUD remains, including the deletion required by `tests/integration/sec05-storage-cleanup.mjs`. All five protected tables retain RLS and zero policies.
- **P2-B / F3** relocates only U05–U07 and U14–U20 to the existing `gymapra_p1_private` namespace. Authenticated policy evaluation retains schema USAGE and predicate EXECUTE. Function ACLs are preserved. Existing service EXECUTE grants do not grant schema USAGE. Neither anon nor service gets private schema rights.
- **F4a remains deferred.** Both preview names remain executable by anonymous and signed-in users. Require an external client inventory, an agreed compatibility window and explicit retirement confirmation before a separate change. Repository searches cannot confirm deployed consumer absence.
- **F5** retains application signatures, overloads, authorization and commercial contracts. P2-B uses ALTER FUNCTION SET SCHEMA to preserve policy references by OID. The manifest pins 35 exact signatures and before/after SHA-256 values of CR-normalized bodies. Of these, 33 need internal schema qualification changes. The invoker-mode offers trigger stays an invoker. The private P1 predicate stays in place. Stop on baseline drift rather than bypassing the checks.

## QA-01 handoff

No shared harness, guard, Playwright, recovery or application file was edited. The current shared `tests/integration/sec03-sec04-db-verification.mjs` setup for owner1 and owner2 invokes `create_owner_account_v2`. Before using that runner against P2-A, its maintainer should switch both calls to `onboard_workspace_v1`, retain the existing three arguments, supply `p_branch_name` as `Main Branch` and `p_code` as null, and preserve authenticated sessions, ID tracking and existing assertions. Historical schema tests remain valid against their own baselines.

## Local verification

The [P2-only harness](../../../../tests/integration/final-sec-p2-local.mjs) used a disposable loopback PostgreSQL 19.0 cluster with simulated Auth and Storage metadata. It modeled the recorded pre-P2 queue grant explicitly and used P1 as a dependency. The P1 suite was not executed.

All seven groups passed.

1. P2-A read-only results, inherited grant rejection, atomic rollback, inverse and replay.
2. Direct denials, canonical concurrent trial provisioning, invalid pilot rollback, queue CRUD, browser denial and both signed-in and anonymous preview paths.
3. P2-B manifest, 10 relocations, policy OIDs, exposure and grant rejection, late rewrite failure rollback and exact inverse.
4. Both installation orders and independent recovery of either migration. Compared function definitions, ACLs and policy expressions after reversal.
5. Recipient checks, hierarchy, owner and profile scope, caller identity and foreign branch denial.
6. Offer trigger and filtering, trainer projection, enrollment, payment reads and follow-up replay.
7. Storage references, immutable receipt, transferred-contract servicing and stale staff revocation.

Node syntax, scoped ESLint with zero warnings and Git whitespace checks passed. No live Auth, PostgREST, Storage service or production result is claimed.

```powershell
$env:FINAL_B_PG_TOOLS = Join-Path $env:TEMP 'gymapra-final-b-pg-tools'
node tests/integration/final-sec-p2-local.mjs
node --check tests/integration/final-sec-p2-local.mjs
node_modules\.bin\eslint.cmd tests/integration/final-sec-p2-local.mjs --max-warnings 0
```

## Future review order and recovery

1. Before any separately authorized execution, confirm project, PostgreSQL 17+ support, P1 baseline, owners, ACLs, exposed schemas, external consumers and a recoverable pre-change catalog snapshot. SQL cannot see all externally supplied PostgREST settings. Confirm actual exclusion of the private schema and check external dependencies on constructors and predicates.
2. Prioritize 000007 and read-only 000008. Require 6, 8 and 5 rows, all true. Verify onboarding, both previews, constructor denials and service cleanup.
3. Independently review 000009 and read-only 000010. Require 35, 10, 1 and 1 rows, all true. Confirm the API schema cache, intended policy results, owner and staff workflows, Storage and billing integrity. Verify public predicate absence and private schema exclusion using real API controls. Reconcile the Advisor by signature.
4. Both migrations use five-second lock and sixty-second statement bounds. Roll back an unsuccessful open transaction. After commit use only the separately approved matching inverse. Check its result against the pre-change snapshot, independently verify any remaining migration and recheck affected clients. A reversal restores broader rights. B reversal restores public names while preserving P1. Reverse B before any future P1 rollback. On drift stop for review.

## SHA-256 of exact SQL files

| File | SHA-256 |
| --- | --- |
| [20261218000007_final_sec_p2a.sql](20261218000007_final_sec_p2a.sql) | `9AECF94B338DE00D1E65E4EB9EB900939374E5CF50385962370CD3604EAD3A19` |
| [20261218000008_final_sec_p2a_verify_readonly.sql](20261218000008_final_sec_p2a_verify_readonly.sql) | `BA355000A05A847D014D449534512B400EB6BCF97798ED28DCED942CE24F86AC` |
| [20261218000009_final_sec_p2b.sql](20261218000009_final_sec_p2b.sql) | `38D4747685D85A15286DE39B6B6DE3DB1B9E85F3D916CF058D71478F8A044C7E` |
| [20261218000010_final_sec_p2b_verify_readonly.sql](20261218000010_final_sec_p2b_verify_readonly.sql) | `04222D39E1B87E9515AB5C4FFADA9A4546AED29A75C68C7D6E63519D1A149457` |
| [recovery/p2a_inverse.sql](recovery/p2a_inverse.sql) | `45362E56F61726D9C4DDA79045B308B201C55B70B540C21B5B2A313B0A0235F6` |
| [recovery/p2b_inverse.sql](recovery/p2b_inverse.sql) | `85B63B284EF6F92F430CC3669E46C9DB7BEF107EF2CBF960D0A5E9475915604E` |
