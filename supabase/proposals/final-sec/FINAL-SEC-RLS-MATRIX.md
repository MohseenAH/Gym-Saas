# FINAL-SEC protected-table matrix

Staging `qlnixtidydervmkldiyw` • PostgreSQL 17.12 • 18 December 2026 • [Advisor rule](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) • [SQL source key](FINAL-SEC-RPC-MATRIX.md)

All five entries are **intentional default-deny tables**. Retain RLS with no browser policies. No browser access exception was found in the table or column grants tested. Do not grant SELECT to quiet this rule.

## Shared catalog evidence

For **each row** the owner is postgres, RLS is enabled, FORCE is off and policy count is zero. PUBLIC has no table ACL. Both anon and authenticated have **none** of SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER or MAINTAIN at table level. Neither has any effective column SELECT, INSERT, UPDATE or REFERENCES, including inherited privileges. Neither has BYPASSRLS. The service role and postgres have BYPASSRLS. Service still requires an object grant. These checks used `pg_class`, `pg_policy`, `pg_attribute`, `pg_roles`, `has_table_privilege` and `has_any_column_privilege`. The pilot column ACL below was also inspected directly.

Default denial applies to ordinary callers. Owner and BYPASSRLS contexts need separate review, including indirect access through a definer. See [PostgreSQL row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) and [privilege functions](https://www.postgresql.org/docs/17/functions-info.html).

| ID | Table and sensitivity | Effective service_role rights | Intended access and source | Assessment and follow-up |
| --- | --- | --- | --- | --- |
| R01 | `public.account_limits` — negotiated account overrides | SELECT, INSERT, UPDATE, DELETE | FB:32–37,58–84,176–219. Internal terms and capacity resolution across gyms. Scoped test setup may manage overrides. | Intentional. Keep writes in controlled administration. Test isolation across accounts, including deletion of a fixture override and fallback to plan values. |
| R02 | `public.pilot_grants` — hash, recipient, validity, redemption and account | Table SELECT. Column INSERT only on code_hash, recipient_id, valid_until and duration_days. Column UPDATE only on revoked_at. | FB:48–67,125–151. Issuance and revocation are privileged. Recipient-bound owner redemption changes protected state inside the RPC. | Intentional. Protect hash and recipient from logs. Test single use, no general service UPDATE, no direct browser reads and no client control of grant duration. |
| R03 | `public.plan_limits` — tier configuration | SELECT only | FB:24–31,58–84. The terms helper coalesces account override and tier limits. | Intentional. Keep defaults and commercial decisions unchanged. Verify configured versus unset behavior with approved isolated data only. |
| R04 | `public.storage_orphans` — private paths, references, retries and error details | SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN | S5:42–66,408–474. Server queue writes and cleanup in `lib/storage/lifecycle.ts:250,283–319` and `lib/storage/orphans.ts:80`. Authorized deletion claims verify reference state. | Browser protection intentional. **Low residual privilege concern** for broad service administration rights. Confirm operational and recovery dependencies before reducing grants. No automatic removal of DELETE. |
| R05 | `public.subscription_events` — request, account, operation, term, actor and time | SELECT only | FB:38–46,58–67,97–151. Owner-context RPCs write activation, extension or pilot events. Account FK cascades on account deletion. | Intentional. Browser cannot edit audit rows. This is not an immutable archive across account deletion. Preserve run-scoped cleanup and request replay checks. |

## Boundaries and acceptance

The catalog confirms that `_account_terms_v1` and `_accept_invitation_r1` have no browser or service EXECUTE. `manage_subscription_v1` and `claim_storage_object_for_deletion_v1` allow service execution and deny both browser roles. Each privileged call still needs operational controls over the service credential. No service identity is a verified human. Authenticated workspace owners have a limited terms projection via U46 and conditional pilot access via U32. They receive no direct access to these tables.

Repeat role and column checks in T0 and T4. For each table, future hosted tests must distinguish a permission failure from a successful empty representation using known fixture IDs and independent state snapshots. A returned protected row, widened column grant or unapproved indirect disclosure fails the gate. Keep all five informational notices in the reviewed exception list, with R04 service scope tracked separately.
