// Windows-only ephemeral PostgreSQL 19.0 loopback verification for FINAL-SEC-B1 (T0, T1, T6).
// Uses FINAL_B_PG_TOOLS offline binaries; zero modifications to staging, production, or SQL proposals.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { randomBytes, randomInt, createHash } = require('node:crypto');

const toolsDir = process.env.FINAL_B_PG_TOOLS;
if (!toolsDir || !path.isAbsolute(toolsDir)) {
  throw new Error('Supply FINAL_B_PG_TOOLS with disposable local PostgreSQL binaries and pg.');
}

const { Client } = require(path.join(toolsDir, 'node_modules/pg'));
const cluster = fs.mkdtempSync(path.join(toolsDir, 'final-sec-b1-'));
const password = randomBytes(32).toString('hex');
const port = randomInt(25200, 35200);
const bin = path.join(toolsDir, 'node_modules/@embedded-postgres/windows-x64/native/bin/');

function invoke(exe, args) {
  const out = spawnSync(bin + exe + '.exe', args, {
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
    },
    encoding: 'utf8',
    timeout: 45000,
    windowsHide: true,
    stdio: exe === 'pg_ctl' ? 'ignore' : 'pipe',
  });
  if (out.status !== 0) {
    throw new Error(
      (out.error?.message || '') +
        ' ' +
        out.status +
        ' ' +
        (out.stderr?.slice(-550) || '') +
        ' ' +
        (out.stdout?.slice(-300) || '')
    );
  }
}

const allClients = [];
async function connect() {
  const c = new Client({
    host: '127.0.0.1',
    port,
    user: 'local_test',
    database: 'postgres',
    password,
    ssl: false,
    statement_timeout: 20000,
    connectionTimeoutMillis: 3000,
  });
  await c.connect();
  allClients.push(c);
  return c;
}

const uid = (i) => '20000000-0000-4000-8000-' + String(i).padStart(12, '0');
const sha256Hex = (value) => createHash('sha256').update(value, 'utf8').digest('hex');

(async () => {
  const pwFile = cluster + '.pw';
  fs.writeFileSync(pwFile, password + '\n', { flag: 'wx', mode: 0o600 });
  try {
    invoke('initdb', [
      '-D',
      cluster,
      '-U',
      'local_test',
      '--pwfile=' + pwFile,
      '-A',
      'scram-sha-256',
      '--no-locale',
      '-E',
      'UTF8',
      '-N',
    ]);
  } finally {
    fs.unlinkSync(pwFile);
  }
  invoke('pg_ctl', [
    '-D',
    cluster,
    '-l',
    cluster + '/server.log',
    '-o',
    '-h 127.0.0.1 -p ' + port + ' -F',
    '-w',
    '-t',
    '15',
    'start',
  ]);

  try {
    const db = await connect();
    const q = async (text, c = db) => (await c.query(text)).rows;
    const scalar = async (text, c = db) => Object.values((await q(text, c))[0])[0];
    const outcome = (p) =>
      p.then(
        (res) => ({ ok: true, rows: res.rows }),
        (err) => ({ ok: false, code: err.code || 'ERR', message: err.message })
      );

    async function assertDeniedRpc(sql, client, expectedCode, label) {
      const res = await outcome(client.query(sql));
      assert.equal(res.ok, false, `${label}: expected rejection, got success`);
      assert.notEqual(res.code, '42883', `${label}: function missing (42883)`);
      assert.notEqual(res.code, '42P01', `${label}: relation missing (42P01)`);
      if (expectedCode) {
        assert.equal(res.code, expectedCode, `${label}: expected SQLSTATE ${expectedCode}, got ${res.code} (${res.message})`);
      }
      return res;
    }

    const read = (rel) => fs.readFileSync(rel, 'utf8');
    const master = read('supabase/master_schema.sql');
    const followUpsSql = read('supabase/migrations/20261215000007_batch05c_follow_ups_persistence.sql');
    const sec03Sql = read('supabase/proposals/20261216000008_sec03_04_unified_atomic_rollout.sql');
    const r1Sql = read('supabase/proposals/20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql');
    const sec05Sql = read('supabase/proposals/20261217000001_sec05_secure_storage_architecture.sql');
    const sec05R2Sql = read('supabase/proposals/20261217000003_sec05_r2_trainer_avatar_access.sql');
    const finalASql = read('supabase/proposals/final-a/20261218000001_sec06_persistence.sql');
    const finalBSql = read('supabase/proposals/final-b/20261218000003_final_b.sql');

    // Bootstrap simulated Supabase Auth, Storage, base schema, and applied security proposals
    await db.query(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text,
        email_confirmed_at timestamptz,
        raw_user_meta_data jsonb
      );
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('test.uid', true), '')::uuid
      $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

      CREATE SCHEMA IF NOT EXISTS storage;
      CREATE TABLE storage.buckets (
        id text PRIMARY KEY,
        name text NOT NULL,
        public boolean NOT NULL DEFAULT false,
        file_size_limit bigint,
        allowed_mime_types text[]
      );
      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL REFERENCES storage.buckets(id),
        name text NOT NULL,
        owner uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (bucket_id, name)
      );
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
        SELECT string_to_array(name, '/')
      $$;
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO authenticated, service_role;
      GRANT SELECT ON TABLE storage.objects TO authenticated;
      GRANT ALL ON TABLE storage.buckets, storage.objects TO service_role;

      ${master.slice(
        master.indexOf('CREATE TABLE IF NOT EXISTS public.accounts'),
        master.indexOf('-- 4. PERFORMANCE INDEXES')
      )}

      ALTER TABLE public.members
        ADD COLUMN IF NOT EXISTS gym_id uuid REFERENCES public.gyms(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS imported_at timestamptz,
        ADD COLUMN IF NOT EXISTS migration_row_id uuid,
        ADD COLUMN IF NOT EXISTS joining_date date,
        ADD COLUMN IF NOT EXISTS gender text,
        ADD COLUMN IF NOT EXISTS date_of_birth date,
        ADD COLUMN IF NOT EXISTS address text,
        ADD COLUMN IF NOT EXISTS emergency_contact_name text,
        ADD COLUMN IF NOT EXISTS emergency_contact_phone text;
      ALTER TABLE public.memberships
        ADD COLUMN IF NOT EXISTS gym_id uuid REFERENCES public.gyms(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS agreed_fee numeric(10,2),
        ADD COLUMN IF NOT EXISTS opening_paid_amount numeric(10,2),
        ADD COLUMN IF NOT EXISTS opening_due_amount numeric(10,2);
      ALTER TABLE public.payments
        ADD COLUMN IF NOT EXISTS status text DEFAULT 'paid',
        ADD COLUMN IF NOT EXISTS enrollment_request_fingerprint text;
      ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS status text DEFAULT 'recorded';
      ALTER TABLE public.attendance
        ADD COLUMN IF NOT EXISTS gym_id uuid REFERENCES public.gyms(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS status text DEFAULT 'checked_in';
      ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.gyms ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.gym_users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.user_branch_access ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
      ${master.slice(
        master.indexOf('CREATE OR REPLACE FUNCTION public.is_gym_staff'),
        master.indexOf('-- 6. OWNER ONBOARDING RPC')
      )}
      CREATE OR REPLACE FUNCTION public.get_member_branch_id(p_member_id uuid)
      RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT branch_id FROM public.members WHERE id = p_member_id
      $$;
      CREATE OR REPLACE FUNCTION public.accept_member_claim_v2(p_token_hash text)
      RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT jsonb_build_object('success', false)
      $$;
      CREATE OR REPLACE FUNCTION public.accept_staff_invitation_v2(p_token_hash text)
      RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT jsonb_build_object('success', false)
      $$;
      CREATE OR REPLACE FUNCTION public.sync_gym_id_from_branch()
      RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$;
      CREATE OR REPLACE FUNCTION public.sync_memberships_gym_and_branch()
      RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$;
    `);

    await db.query(followUpsSql.slice(0, followUpsSql.lastIndexOf('COMMIT;') + 7));
    await db.query(sec03Sql);
    await db.query(r1Sql);
    await db.query(sec05Sql);
    await db.query(sec05R2Sql);
    await db.query(finalASql);
    await db.query(finalBSql);

    // =========================================================================
    // T0: Catalog Verification (46 distinct signatures across N01-N02 & U01-U46 + 5 protected tables R01-R05)
    // =========================================================================
    const rpcExpectations = [
      // [proname, args, anonExec, authExec, serviceExec]
      ['verify_invitation_token', 'p_token_hash text', true, true, true],
      ['verify_invitation_token_v2', 'p_token_hash text', true, true, true],
      ['accept_invitation', 'p_token_hash text', false, true, false],
      ['accept_staff_invitation_v2', 'p_token_hash text', false, true, false],
      ['assign_membership_v1', 'p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_plan_id uuid, p_start_date date, p_amount_paid numeric, p_payment_method text, p_payment_date date, p_notes text, p_idempotency_key text', false, true, true],
      ['attach_expense_receipt_v1', 'p_gym_id uuid, p_expense_id uuid, p_receipt_path text', false, true, true],
      ['can_manage_gym_user', 'p_gym_id uuid, p_target_user_id uuid, p_target_role text', false, true, true],
      ['can_view_member_avatar_v1', 'p_gym_id uuid, p_member_id uuid, p_avatar_path text', false, true, true],
      ['can_view_profile', 'p_profile_id uuid', false, true, true],
      ['create_expense_v1', 'p_gym_id uuid, p_branch_id uuid, p_category text, p_amount numeric, p_expense_date date, p_payment_method text, p_description text, p_receipt_url text, p_idempotency_key text', false, true, true],
      ['create_owner_account', 'p_name text, p_gym_name text, p_phone text', false, true, true],
      ['create_owner_account_v2', 'p_full_name text, p_gym_name text, p_phone text', false, true, true],
      ['get_member_payments_for_staff_v1', 'p_gym_id uuid, p_member_id uuid', false, true, true],
      ['get_trainer_members_v1', 'p_gym_id uuid, p_branch_id uuid', false, true, true],
      ['get_trainer_membership_eligibility_v1', 'p_gym_id uuid, p_branch_id uuid, p_member_id uuid', false, true, true],
      ['has_branch_access', 'p_branch_id uuid, p_user_id uuid', false, true, true],
      ['has_branch_read_access', 'p_branch_id uuid, p_user_id uuid', false, true, true],
      ['has_follow_up_role', 'p_gym_id uuid, p_allowed_roles text[]', false, true, true],
      ['has_gym_role', 'p_gym_id uuid, p_roles text[], p_branch_id uuid, p_allow_archived boolean', false, true, true],
      ['is_gym_owner', 'p_gym_id uuid, p_user_id uuid', false, true, true],
      ['is_gym_owner_or_partner', 'p_gym_id uuid', false, true, true],
      ['is_gym_staff', 'p_gym_id uuid, p_user_id uuid', false, true, true],
      ['is_member_owner', 'p_member_id uuid, p_user_id uuid', false, true, true],
      ['manage_membership_v1', 'p_gym_id uuid, p_membership_id uuid, p_action text', false, true, true],
      ['manage_membership_v1', 'p_gym_id uuid, p_membership_id uuid, p_action text, p_reason text', false, true, false],
      ['member_self_checkin_v1', 'p_gym_id uuid, p_member_id uuid', false, true, true],
      ['onboard_workspace_v1', 'p_full_name text, p_gym_name text, p_phone text, p_branch_name text, p_code text', false, true, false],
      ['quick_enroll_member_v1', 'p_gym_id uuid, p_branch_id uuid, p_full_name text, p_phone text, p_email text, p_notes text, p_joining_date date, p_plan_id uuid, p_start_date date, p_discount numeric, p_amount_paid numeric, p_payment_method text, p_token_hash text, p_allow_duplicate_phone boolean, p_payment_idempotency_key text', false, true, true],
      ['quick_import_members_v1', 'p_gym_id uuid, p_branch_id uuid, p_rows jsonb', false, true, true],
      ['quick_manual_checkin_v1', 'p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_is_override boolean', false, true, true],
      ['quick_manual_checkin_v1', 'p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_is_override boolean, p_override_reason text', false, true, false],
      ['record_follow_up_activity_v1', 'p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_event_type text, p_channel text, p_outcome text, p_membership_id uuid, p_note text, p_next_follow_up_date date, p_promise_date date, p_promise_amount numeric, p_idempotency_key text', false, true, true],
      ['record_payment_v1', 'p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_membership_id uuid, p_amount numeric, p_payment_method text, p_payment_status text, p_payment_date date, p_notes text, p_idempotency_key text', false, true, true],
      ['redeem_pilot_code_v1', 'p_gym_id uuid, p_code text', false, true, false],
      ['renew_membership_v1', 'p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_plan_id uuid, p_start_date date, p_discount numeric, p_amount_paid numeric, p_payment_method text, p_payment_date date, p_notes text, p_idempotency_key text', false, true, true],
      ['rotate_staff_invitation_v1', 'p_gym_id uuid, p_invitation_id uuid, p_token_hash text', false, true, false],
      ['set_gym_logo_v1', 'p_gym_id uuid, p_new_path text, p_expected_previous_path text', false, true, true],
      ['set_member_avatar_v1', 'p_gym_id uuid, p_member_id uuid, p_new_path text, p_expected_previous_path text', false, true, true],
      ['set_profile_avatar_v1', 'p_new_path text, p_expected_previous_path text', false, true, true],
      ['undo_attendance_checkin_v1', 'p_gym_id uuid, p_attendance_id uuid', false, true, true],
      ['update_expense_v1', 'p_gym_id uuid, p_expense_id uuid, p_branch_id uuid, p_category text, p_amount numeric, p_expense_date date, p_payment_method text, p_description text, p_receipt_url text', false, true, true],
      ['update_membership_v1', 'p_gym_id uuid, p_membership_id uuid, p_operation text, p_start_date date, p_end_date date, p_new_plan_id uuid, p_notes text', false, true, true],
      ['update_staff_access_v1', 'p_gym_id uuid, p_gym_user_id uuid, p_role text, p_branch_ids uuid[]', false, true, false],
      ['verify_or_reject_payment_v1', 'p_gym_id uuid, p_payment_id uuid, p_action text, p_rejection_reason text', false, true, true],
      ['void_expense_v1', 'p_gym_id uuid, p_expense_id uuid, p_reason text', false, true, true],
      ['workspace_entitlements_v1', 'p_gym_id uuid', false, true, false],
    ];
    assert.equal(rpcExpectations.length, 46, 'Expected 46 distinct Advisor SECURITY DEFINER function signatures');

    const catalogRows = await q(`
      SELECT
        p.oid,
        p.proname,
        pg_get_function_identity_arguments(p.oid) AS args,
        p.prosecdef,
        p.proconfig,
        has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec,
        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
        has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_exec
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.prokind = 'f'
    `);

    for (const [name, args, expAnon, expAuth, expSvc] of rpcExpectations) {
      const match = catalogRows.find((r) => r.proname === name && r.args === args);
      assert.ok(match, `Missing expected RPC signature: ${name}(${args})`);
      assert.equal(match.prosecdef, true, `${name}(${args}) must be SECURITY DEFINER`);
      assert.ok(
        Array.isArray(match.proconfig) && match.proconfig.some((c) => c === 'search_path=""' || c === 'search_path='),
        `${name}(${args}) must pin search_path=''; got ${JSON.stringify(match.proconfig)}`
      );
      assert.equal(match.pub_exec, false, `${name}(${args}) must revoke PUBLIC EXECUTE`);
      assert.equal(match.anon_exec, expAnon, `${name}(${args}) anon EXECUTE mismatch`);
      assert.equal(match.auth_exec, expAuth, `${name}(${args}) authenticated EXECUTE mismatch`);
      assert.equal(match.svc_exec, expSvc, `${name}(${args}) service_role EXECUTE mismatch`);
    }

    // Internal/service-only helpers must remain non-executable by PUBLIC, anon, authenticated
    const privateHelpers = [
      ['_get_gym_owner_id', 'p_gym_id uuid'],
      ['_compute_membership_due_locked', 'p_membership_id uuid'],
      ['_accept_invitation_r1', 'p_token_hash text'],
      ['_account_terms_v1', 'p_account_id uuid'],
      ['manage_subscription_v1', 'p_account_id uuid, p_request_id uuid, p_operation text, p_tier text, p_ends_at timestamp with time zone, p_operator_id uuid'],
      ['claim_storage_object_for_deletion_v1', 'p_bucket_id text, p_object_path text, p_gym_id uuid, p_entity_type text, p_entity_id uuid, p_reason text, p_actor_id uuid'],
    ];
    for (const [name, args] of privateHelpers) {
      const match = catalogRows.find((r) => r.proname === name && r.args === args);
      assert.ok(match, `Missing expected private/service helper: ${name}(${args})`);
      assert.equal(match.pub_exec, false, `${name} PUBLIC execute must be revoked`);
      assert.equal(match.anon_exec, false, `${name} anon execute must be revoked`);
      assert.equal(match.auth_exec, false, `${name} authenticated execute must be revoked`);
    }

    // Verify all 5 R01-R05 protected tables have RLS enabled, 0 policies, and zero anon/authenticated/PUBLIC privileges
    const protectedTables = ['account_limits', 'pilot_grants', 'plan_limits', 'storage_orphans', 'subscription_events'];
    for (const tbl of protectedTables) {
      const row = (
        await q(`
          SELECT
            c.relrowsecurity,
            (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = '${tbl}') AS policy_count,
            has_table_privilege('public', 'public.${tbl}', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS pub_priv,
            has_table_privilege('anon', 'public.${tbl}', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS anon_priv,
            has_table_privilege('authenticated', 'public.${tbl}', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS auth_priv,
            has_any_column_privilege('anon', 'public.${tbl}', 'SELECT,INSERT,UPDATE,REFERENCES') AS anon_col_priv,
            has_any_column_privilege('authenticated', 'public.${tbl}', 'SELECT,INSERT,UPDATE,REFERENCES') AS auth_col_priv
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = '${tbl}'
        `)
      )[0];
      assert.equal(row.relrowsecurity, true, `${tbl}: RLS must be enabled`);
      assert.equal(row.policy_count, 0, `${tbl}: expected 0 browser policies`);
      assert.equal(row.pub_priv, false, `${tbl}: PUBLIC privileges must be absent`);
      assert.equal(row.anon_priv, false, `${tbl}: anon privileges must be absent`);
      assert.equal(row.auth_priv, false, `${tbl}: authenticated privileges must be absent`);
      assert.equal(row.anon_col_priv, false, `${tbl}: anon column privileges must be absent`);
      assert.equal(row.auth_col_priv, false, `${tbl}: authenticated column privileges must be absent`);
    }
    console.log('PASS T0 catalog reconciliation: 46 RPC signatures, 6 private helpers, 5 policy-free tables verified');

    // =========================================================================
    // Seed Isolated Multi-Tenant, Multi-Branch & Linked-Member Fixtures
    // =========================================================================
    // Users:
    // 1: Acc1 Owner
    // 2: Acc1 Gym1 Partner
    // 3: Acc1 Gym1 Manager A (Branch A only)
    // 4: Acc1 Gym1 Manager B (Branch B only)
    // 5: Acc1 Gym1 Manager AB (Branches A + B)
    // 6: Acc1 Gym1 Staff A (Branch A only)
    // 7: Acc1 Gym1 Staff B (Branch B only)
    // 8: Acc1 Gym1 Trainer A (Branch A only)
    // 9: Acc1 Gym1 Unassigned Staff (active gym_users, 0 user_branch_access rows)
    // 10: Acc1 Gym1 Suspended Manager (status='suspended', has Branch A)
    // 11: Acc2 Owner (Foreign account)
    // 12: Authenticated user with NO workspace
    // 13: Linked Active Member (M_active, Branch A, current active plan)
    // 14: Linked Inactive Member (M_inactive, Branch A, historical plan + payment)
    // 15: Linked Suspended Member (M_suspended, Branch A, historical plan + payment)
    // 16: Linked Active Expired-Contract Member (M_expired, Branch A)
    // 17: Linked Active Future-Contract Member (M_future, Branch A)
    await db.query(`
      INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      SELECT
        ('20000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
        'user' || i || '@gymapra-test.local',
        now(),
        '{}'::jsonb
      FROM generate_series(1, 17) AS i;
    `);

    const asRole = async (roleName, userIdx = null) => {
      const c = await connect();
      if (userIdx !== null) {
        await c.query(`SET ROLE ${roleName}; SELECT set_config('test.uid', '${uid(userIdx)}', false)`);
      } else {
        await c.query(`SET ROLE ${roleName}; SELECT set_config('test.uid', '', false)`);
      }
      return c;
    };

    const anonClient = await asRole('anon');
    const owner1 = await asRole('authenticated', 1);
    const partner1 = await asRole('authenticated', 2);
    const managerA = await asRole('authenticated', 3);
    const managerB = await asRole('authenticated', 4);
    const managerAB = await asRole('authenticated', 5);
    const staffA = await asRole('authenticated', 6);
    const staffB = await asRole('authenticated', 7);
    const trainerA = await asRole('authenticated', 8);
    const unassignedStaff = await asRole('authenticated', 9);
    const suspendedMgr = await asRole('authenticated', 10);
    const foreignOwner = await asRole('authenticated', 11);
    const noGymUser = await asRole('authenticated', 12);
    const mActiveClient = await asRole('authenticated', 13);
    const mInactiveClient = await asRole('authenticated', 14);
    const mSuspendedClient = await asRole('authenticated', 15);
    const mExpiredClient = await asRole('authenticated', 16);
    const mFutureClient = await asRole('authenticated', 17);

    // Owner 1 creates Account 1 + Gym 1 + Branch A
    const ws1 = await scalar(
      `SELECT onboard_workspace_v1('Owner One', 'Gym One', '919000000001', 'Branch A', null)`,
      owner1
    );
    const gym1 = ws1.gym_id;
    const branchA = ws1.branch_id;
    const branchB = await scalar(
      `INSERT INTO public.branches (gym_id, name, is_active) VALUES ('${gym1}', 'Branch B', true) RETURNING id`,
      owner1
    );
    const branchCArchived = await scalar(
      `INSERT INTO public.branches (gym_id, name, is_active) VALUES ('${gym1}', 'Branch C Archived', false) RETURNING id`,
      owner1
    );

    // Owner 1 creates second gym (Gym 2) under Account 1 to test cross-gym isolation within same account
    const gym2 = await scalar(
      `INSERT INTO public.gyms (account_id, name) VALUES ('${ws1.account_id}', 'Gym Two') RETURNING id`
    );
    const gym2Branch = await scalar(
      `INSERT INTO public.branches (gym_id, name, is_active) VALUES ('${gym2}', 'Gym2 Branch', true) RETURNING id`
    );

    // Account 2 Foreign Owner creates Foreign Gym
    const wsForeign = await scalar(
      `SELECT onboard_workspace_v1('Foreign Owner', 'Foreign Gym', '919000000011', 'Foreign Main', null)`,
      foreignOwner
    );
    const foreignGym = wsForeign.gym_id;

    // Provision Gym 1 staff & assignments
    async function addStaff(userIdx, role, branchIds, status = 'active', targetGym = gym1) {
      await db.query(
        `INSERT INTO public.profiles (id, full_name) VALUES ('${uid(userIdx)}', 'Staff ${userIdx}') ON CONFLICT DO NOTHING`
      );
      const guId = await scalar(
        `INSERT INTO public.gym_users (gym_id, user_id, role, status)
         VALUES ('${targetGym}', '${uid(userIdx)}', '${role}', '${status}') RETURNING id`
      );
      for (const br of branchIds) {
        await db.query(
          `INSERT INTO public.user_branch_access (gym_user_id, branch_id) VALUES ('${guId}', '${br}')`
        );
      }
      return guId;
    }

    await addStaff(2, 'partner', []);
    await addStaff(3, 'manager', [branchA]);
    await addStaff(4, 'manager', [branchB]);
    await addStaff(5, 'manager', [branchA, branchB]);
    await addStaff(6, 'staff', [branchA]);
    const staffBGuId = await addStaff(7, 'staff', [branchB]);
    await addStaff(8, 'trainer', [branchA]);
    await addStaff(9, 'staff', []); // active staff, zero branch assignments
    await addStaff(10, 'manager', [branchA], 'suspended');

    // Runtime T0 denial check against seeded R01-R05 rows
    await db.query(`INSERT INTO public.account_limits (account_id, members, staff, branches) VALUES ('${ws1.account_id}', 100, 50, 10)`);
    for (const c of [anonClient, owner1, staffA, mActiveClient]) {
      for (const tbl of ['account_limits', 'pilot_grants', 'plan_limits', 'storage_orphans', 'subscription_events']) {
        await assertDeniedRpc(`SELECT * FROM public.${tbl}`, c, '42501', `${tbl} runtime denial`);
      }
    }

    // =========================================================================
    // T1: Invitation Preview Compatibility (N01/N02 & U42/U43)
    // =========================================================================
    const tokValid = sha256Hex('t1-valid-staff');
    const tokExpired = sha256Hex('t1-expired-staff');
    const tokRevoked = sha256Hex('t1-revoked-staff');
    const tokAccepted = sha256Hex('t1-accepted-staff');
    const tokRotOld = sha256Hex('t1-rotated-old');
    const tokRotNew = sha256Hex('t1-rotated-new');
    const tokMember = sha256Hex('t1-legacy-member');

    await db.query(`
      INSERT INTO public.invitations (gym_id, email, phone, type, role, branch_ids, token_hash, status, invited_by, expires_at)
      VALUES
        ('${gym1}', 'secret-staff@gymapra-test.local', '9876500001', 'staff', 'staff', ARRAY['${branchA}'::uuid], '${tokValid}', 'pending', '${uid(1)}', now() + interval '3 days'),
        ('${gym1}', 'expired@gymapra-test.local', null, 'staff', 'staff', ARRAY['${branchA}'::uuid], '${tokExpired}', 'pending', '${uid(1)}', now() - interval '1 hour'),
        ('${gym1}', 'revoked@gymapra-test.local', null, 'staff', 'manager', ARRAY['${branchA}'::uuid], '${tokRevoked}', 'revoked', '${uid(1)}', now() + interval '3 days'),
        ('${gym1}', 'accepted@gymapra-test.local', null, 'staff', 'trainer', ARRAY['${branchA}'::uuid], '${tokAccepted}', 'accepted', '${uid(1)}', now() + interval '3 days'),
        ('${gym1}', null, '9876500002', 'member', 'member', ARRAY['${branchA}'::uuid], '${tokMember}', 'pending', '${uid(1)}', now() + interval '3 days');
    `);
    const rotOrigId = await scalar(`
      INSERT INTO public.invitations (gym_id, email, type, role, branch_ids, token_hash, status, invited_by)
      VALUES ('${gym1}', 'rotate@gymapra-test.local', 'staff', 'manager', ARRAY['${branchA}'::uuid], '${tokRotOld}', 'pending', '${uid(1)}')
      RETURNING id
    `);
    await q(`SELECT public.rotate_staff_invitation_v1('${gym1}', '${rotOrigId}', '${tokRotNew}')`, owner1);

    const expectedGenericInvalid = { valid: false, error: 'Invitation expired or not found' };
    for (const [label, client] of [['anon', anonClient], ['signed-in owner1', owner1], ['signed-in noGymUser', noGymUser]]) {
      for (const fnName of ['verify_invitation_token', 'verify_invitation_token_v2']) {
        const validPreview = await scalar(`SELECT public.${fnName}('${tokValid}')`, client);
        assert.deepEqual(Object.keys(validPreview).sort(), ['gym_name', 'role', 'type', 'valid'], `${label} ${fnName} keys`);
        assert.deepEqual(validPreview, { valid: true, gym_name: 'Gym One', type: 'staff', role: 'staff' });

        const rotatedNewPreview = await scalar(`SELECT public.${fnName}('${tokRotNew}')`, client);
        assert.deepEqual(rotatedNewPreview, { valid: true, gym_name: 'Gym One', type: 'staff', role: 'manager' });

        // Legacy type='member' pending link returns minimal preview (policy check required; page rejects non-staff)
        const memberPreview = await scalar(`SELECT public.${fnName}('${tokMember}')`, client);
        assert.deepEqual(memberPreview, { valid: true, gym_name: 'Gym One', type: 'member', role: 'member' });

        for (const badTok of [tokExpired, tokRevoked, tokAccepted, tokRotOld, sha256Hex('bogus')]) {
          const invalidRes = await scalar(`SELECT public.${fnName}('${badTok}')`, client);
          assert.deepEqual(invalidRes, expectedGenericInvalid, `${label} ${fnName} invalid token mismatch`);
        }
        assert.deepEqual(await scalar(`SELECT public.${fnName}(NULL)`, client), expectedGenericInvalid);
        assert.deepEqual(await scalar(`SELECT public.${fnName}('')`, client), expectedGenericInvalid);
      }
    }
    // Anonymous caller cannot accept an invitation
    await assertDeniedRpc(`SELECT public.accept_staff_invitation_v2('${tokValid}')`, anonClient, '42501', 'anon cannot accept invite');
    console.log('PASS T1 invitation preview: pre-login/signed-in canonical & v2 parity, minimal fields, generic failures, zero PII');

    // =========================================================================
    // T6-A: Historical Payment Visibility Across Member Branch Transfer (F1 / U11)
    // =========================================================================
    const planA = await scalar(
      `INSERT INTO public.membership_plans (branch_id, name, duration_days, price, is_active)
       VALUES ('${branchA}', 'Plan A 2000', 30, 2000, true) RETURNING id`
    );
    await scalar(
      `INSERT INTO public.membership_plans (branch_id, name, duration_days, price, is_active)
       VALUES ('${branchB}', 'Plan B 3000', 30, 3000, true) RETURNING id`
    );
    await scalar(
      `INSERT INTO public.membership_plans (branch_id, name, duration_days, price, is_active)
       VALUES ('${branchCArchived}', 'Archived C Plan', 30, 1500, true) RETURNING id`
    );

    // Enroll transferred member M1 in Branch A with paid P1=1000 via quick_enroll_member_v1 (as Staff A)
    const enrollM1 = await scalar(
      `SELECT public.quick_enroll_member_v1(
        '${gym1}', '${branchA}', 'Transferred Member', '919111111101', 'm1@gymapra-test.local',
        null, CURRENT_DATE, '${planA}', CURRENT_DATE, 0, 1000, 'cash', null, false, 'enroll-key-1'
      )`,
      staffA
    );
    assert.equal(enrollM1.success, true);
    const m1 = enrollM1.member_id;
    const ms1 = enrollM1.membership_id;
    const p1 = enrollM1.payment_id;
    await db.query(`UPDATE public.payments SET notes = 'Branch A installment' WHERE id = '${p1}'`);

    // Add pending payment P2=400 in Branch A (as Staff A)
    const recP2 = await scalar(
      `SELECT public.record_payment_v1(
        '${gym1}', '${branchA}', '${m1}', '${ms1}', 400, 'upi', 'pending', CURRENT_DATE, 'Branch A pending', 'pay-a-pending'
      )`,
      staffA
    );
    const p2 = recP2.payment_id;

    // Also create imported unknown-balance member M_hist in Branch A
    const importRes = await scalar(
      `SELECT public.quick_import_members_v1('${gym1}', '${branchA}', '${JSON.stringify([
        { row_id: uid(900), full_name: 'Historical Import', phone: '919111111109', plan_id: planA, start_date: '2026-01-01', end_date: '2026-01-31' },
      ])}')`,
      owner1
    );
    assert.equal(importRes[0].status, 'imported', JSON.stringify(importRes[0]));
    const mHist = importRes[0].member_id;

    // Owner transfers M1 from Branch A -> Branch B
    await q(`UPDATE public.members SET branch_id = '${branchB}' WHERE id = '${m1}'`, owner1);
    assert.equal(await scalar(`SELECT branch_id FROM public.members WHERE id = '${m1}'`), branchB);

    // Staff B records P3=500 in Branch B on MS1 with idempotency key 'pay-b-1'
    const recP3 = await scalar(
      `SELECT public.record_payment_v1(
        '${gym1}', '${branchB}', '${m1}', '${ms1}', 500, 'card', 'paid', CURRENT_DATE, 'Branch B installment', 'pay-b-1'
      )`,
      staffB
    );
    assert.equal(recP3.is_duplicate, false);
    const p3 = recP3.payment_id;

    // Verify historical branch attribution & immutability triggers
    assert.equal(await scalar(`SELECT branch_id FROM public.payments WHERE id = '${p1}'`), branchA);
    assert.equal(await scalar(`SELECT created_by FROM public.payments WHERE id = '${p1}'`), uid(6));
    assert.equal(await scalar(`SELECT branch_id FROM public.payments WHERE id = '${p2}'`), branchA);
    assert.equal(await scalar(`SELECT branch_id FROM public.payments WHERE id = '${p3}'`), branchB);
    assert.equal(await scalar(`SELECT created_by FROM public.payments WHERE id = '${p3}'`), uid(7));

    await assertDeniedRpc(`UPDATE public.payments SET branch_id = '${branchB}' WHERE id = '${p1}'`, owner1, '42501', 'payments immutable');
    await assertDeniedRpc(`DELETE FROM public.payments WHERE id = '${p1}'`, owner1, '42501', 'payments non-deletable');

    // Verify dues calculation preserves Branch A P1 (1000) + Branch B P3 (500) => 500 remaining on agreed_fee 2000
    await assertDeniedRpc(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 500.01, 'cash', 'paid', CURRENT_DATE, 'Overpay test', 'pay-over-1')`,
      staffB,
      '22023',
      'post-transfer overpayment rejected'
    );
    // Idempotent retry with identical payload + actor returns original P3 without duplicating rows
    const retryP3 = await scalar(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 500, 'card', 'paid', CURRENT_DATE, 'Branch B installment', 'pay-b-1')`,
      staffB
    );
    assert.equal(retryP3.is_duplicate, true);
    assert.equal(retryP3.payment_id, p3);
    assert.equal(await scalar(`SELECT count(*)::int FROM public.payments WHERE member_id = '${m1}'`), 3);
    // Changed payload on same idempotency key or different actor fails 23505
    await assertDeniedRpc(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 400, 'card', 'paid', CURRENT_DATE, 'Branch B installment', 'pay-b-1')`,
      staffB,
      '23505',
      'idempotency changed amount conflict'
    );
    await assertDeniedRpc(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 500, 'card', 'paid', CURRENT_DATE, 'Branch B installment', 'pay-b-1')`,
      managerB,
      '23505',
      'idempotency cross-actor conflict'
    );
    // Old Branch A staff cannot record new payment against transferred M1 in Branch A
    await assertDeniedRpc(
      `SELECT public.record_payment_v1('${gym1}', '${branchA}', '${m1}', '${ms1}', 100, 'cash', 'paid', CURRENT_DATE, 'Old branch attempt', 'pay-old-br')`,
      staffA,
      '23514',
      'old branch payment collection rejected after transfer'
    );
    // Unknown imported dues remain unknown (NULL) cleanly without fabricating zero/fee
    const histDue = await q(`SELECT agreed_fee, opening_paid, opening_due, is_unknown_history FROM public._compute_membership_due_locked((SELECT id FROM public.memberships WHERE member_id = '${mHist}' LIMIT 1))`);
    assert.equal(histDue[0].is_unknown_history, true);
    assert.equal(histDue[0].opening_due, null);

    // Compare visibility across roles
    const directPaymentIds = async (c, targetMember = m1) =>
      (await q(`SELECT id FROM public.payments WHERE member_id = '${targetMember}' ORDER BY id`, c)).map((r) => r.id);
    const directMembershipIds = async (c, targetMember = m1) =>
      (await q(`SELECT id FROM public.memberships WHERE member_id = '${targetMember}' ORDER BY id`, c)).map((r) => r.id);
    const staffRpcPayments = async (c, targetGym = gym1, targetMember = m1) =>
      q(`SELECT id, amount, notes FROM public.get_member_payments_for_staff_v1('${targetGym}', '${targetMember}') ORDER BY id`, c);

    // Owner, Partner, Manager AB: complete visibility across direct RLS + RPC
    for (const [label, c] of [['owner1', owner1], ['partner1', partner1], ['managerAB', managerAB]]) {
      assert.equal((await directPaymentIds(c)).length, 3, `${label} direct payments count`);
      assert.deepEqual(await directMembershipIds(c), [ms1], `${label} direct memberships`);
      assert.equal((await staffRpcPayments(c)).length, 3, `${label} RPC payments count`);
    }

    // Manager A: sees Branch A historical P1 & P2 directly, CANNOT see MS1 (members_select blocks M1 after move to B!), verifies P2, DENIED U11
    assert.deepEqual(await directPaymentIds(managerA), [p1, p2].sort(), 'managerA sees only Branch A direct payments');
    assert.deepEqual(await directMembershipIds(managerA), [], 'VERIFIED F1 FINDING: memberships_select nested members RLS hides MS1 from old-branch Manager A after transfer');
    await assertDeniedRpc(`SELECT * FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, managerA, '42501', 'managerA denied U11 after transfer');
    const approveP2 = await scalar(`SELECT public.verify_or_reject_payment_v1('${gym1}', '${p2}', 'approve', null)`, managerA);
    assert.equal(approveP2.approved, true);

    // Manager B: sees ONLY Branch B P3 on direct payments_select, sees 0 memberships on MS1 (branch_id = Branch A!), YET gets all 3 rows via U11 RPC (F1 divergence)
    assert.deepEqual(await directPaymentIds(managerB), [p3], 'managerB sees only Branch B payment P3 directly');
    assert.deepEqual(await directMembershipIds(managerB), [], 'VERIFIED F1 FINDING: managerB gets 0 memberships for Branch A MS1 directly');
    assert.equal((await staffRpcPayments(managerB)).length, 3, 'CURRENT F1 BEHAVIOR (U11): Manager B gets all 3 rows via get_member_payments_for_staff_v1');
    const staffBRpcRows = await staffRpcPayments(staffB);
    assert.equal(staffBRpcRows.length, 3, 'CURRENT F1 BEHAVIOR (U11): Branch B staff sees Branch A historical payments & notes via member.branch_id check');
    assert.equal(staffBRpcRows.some((r) => r.notes === 'Branch A installment'), true);
    assert.deepEqual(await directPaymentIds(staffB), [], 'staff role has 0 direct payments under payments_select');
    assert.deepEqual(await directMembershipIds(staffB), [], 'staff B sees 0 Branch A MS1 contracts');
    await assertDeniedRpc(`SELECT * FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, staffA, '42501', 'staffA denied U11 after transfer');
    await assertDeniedRpc(`SELECT public.verify_or_reject_payment_v1('${gym1}', '${p2}', 'reject', 'no')`, staffB, '42501', 'staff cannot verify/reject payment');

    // Out-of-scope actors: Trainer A, Unassigned Staff, Suspended Manager, Foreign Account 2 Owner, No-gym User, Anon
    for (const [label, c] of [
      ['trainerA', trainerA],
      ['unassignedStaff', unassignedStaff],
      ['suspendedMgr', suspendedMgr],
      ['foreignOwner', foreignOwner],
      ['noGymUser', noGymUser],
    ]) {
      assert.deepEqual(await directPaymentIds(c), [], `${label}: 0 direct payments`);
      assert.deepEqual(await directMembershipIds(c), [], `${label}: 0 direct memberships`);
      await assertDeniedRpc(`SELECT * FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, c, '42501', `${label}: denied U11`);
      await assertDeniedRpc(`SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 10, 'cash', 'paid', CURRENT_DATE, null, 'bad-${label}')`, c, '42501', `${label}: denied payment record`);
    }
    await assertDeniedRpc(`SELECT id FROM public.payments WHERE member_id = '${m1}'`, anonClient, '42501', 'anon: direct payments denied');
    await assertDeniedRpc(`SELECT id FROM public.memberships WHERE member_id = '${m1}'`, anonClient, '42501', 'anon: direct memberships denied');
    await assertDeniedRpc(`SELECT * FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, anonClient, '42501', 'anon: denied U11');
    await assertDeniedRpc(`SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 10, 'cash', 'paid', CURRENT_DATE, null, 'bad-anon')`, anonClient, '42501', 'anon: denied payment record');
    // Cross-gym within same account: Owner 1 passing gym2 ID with Gym 1 member m1 must fail, and Gym 1 staff cannot write to gym2Branch
    await assertDeniedRpc(`SELECT * FROM public.get_member_payments_for_staff_v1('${gym2}', '${m1}')`, owner1, '42501', 'cross-gym m1 denied even for same account owner');
    await assertDeniedRpc(`SELECT public.record_payment_v1('${gym2}', '${gym2Branch}', '${m1}', '${ms1}', 10, 'cash', 'paid', CURRENT_DATE, null, 'cross-gym-branch')`, staffB, '42501', 'Gym 1 staff denied access to same-account Gym 2 branch');
    console.log('PASS T6-A transfer & historical payment visibility, dues preservation, idempotency, and cross-gym/role denials');

    // =========================================================================
    // T6-B: Linked Member Status (active, inactive, suspended, expired, future, unlinked) & Stale Sessions (F2 / U21)
    // =========================================================================
    async function seedLinkedMember(userIdx, status, contractKind) {
      await db.query(`INSERT INTO public.profiles (id, full_name) VALUES ('${uid(userIdx)}', 'Member ${userIdx}') ON CONFLICT DO NOTHING`);
      const mId = await scalar(`
        INSERT INTO public.members (gym_id, branch_id, user_id, full_name, phone, status)
        VALUES ('${gym1}', '${branchA}', '${uid(userIdx)}', 'Member ${userIdx}', '9192222200${userIdx}', '${status}')
        RETURNING id
      `);
      const dates =
        contractKind === 'active'
          ? `CURRENT_DATE - interval '5 days', CURRENT_DATE + interval '25 days', 'active'`
          : contractKind === 'future'
            ? `CURRENT_DATE + interval '5 days', CURRENT_DATE + interval '35 days', 'active'`
            : `CURRENT_DATE - interval '30 days', CURRENT_DATE - interval '2 days', 'expired'`;
      const msId = await scalar(`
        INSERT INTO public.memberships (gym_id, branch_id, member_id, plan_id, start_date, end_date, status, agreed_fee)
        VALUES ('${gym1}', '${branchA}', '${mId}', '${planA}', ${dates}, 2000)
        RETURNING id
      `);
      const payId = await scalar(`
        INSERT INTO public.payments (gym_id, branch_id, member_id, membership_id, amount, payment_method, payment_status, status, payment_date, created_by)
        VALUES ('${gym1}', '${branchA}', '${mId}', '${msId}', 2000, 'upi', 'paid', 'paid', CURRENT_DATE - 1, '${uid(1)}')
        RETURNING id
      `);
      const attId = await scalar(`
        INSERT INTO public.attendance (gym_id, branch_id, member_id, check_in_date, check_in_method)
        VALUES ('${gym1}', '${branchA}', '${mId}', CURRENT_DATE - 1, 'member_portal')
        RETURNING id
      `);
      return { mId, msId, payId, attId };
    }

    const activeM = await seedLinkedMember(13, 'active', 'active');
    const inactiveM = await seedLinkedMember(14, 'inactive', 'expired');
    const suspendedM = await seedLinkedMember(15, 'suspended', 'active');
    const expiredM = await seedLinkedMember(16, 'active', 'expired');
    const futureM = await seedLinkedMember(17, 'active', 'future');

    // Seed active notice on Branch A
    await scalar(
      `INSERT INTO public.notices (gym_id, branch_id, title, content, is_active, published_at, expires_at, created_by)
       VALUES ('${gym1}', '${branchA}', 'Active Notice', 'Hello members', true, now() - interval '1 hour', now() + interval '1 day', '${uid(1)}') RETURNING id`,
      owner1
    );

    // 1. Operational self check-in (`member_self_checkin_v1`) enforces active status, active branch, valid contract
    const okCheckin = await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${activeM.mId}')`, mActiveClient);
    assert.equal(okCheckin.success, true);
    assert.equal(okCheckin.already_checked_in, false);
    const dupCheckin = await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${activeM.mId}')`, mActiveClient);
    assert.equal(dupCheckin.success, true);
    assert.equal(dupCheckin.already_checked_in, true);

    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${inactiveM.mId}')`, mInactiveClient)).code, 'inactive');
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${suspendedM.mId}')`, mSuspendedClient)).code, 'inactive');
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${expiredM.mId}')`, mExpiredClient)).code, 'expired');
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${futureM.mId}')`, mFutureClient)).code, 'upcoming');
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${activeM.mId}')`, noGymUser)).code, 'forbidden');
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${activeM.mId}')`, mSuspendedClient)).code, 'forbidden');
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${foreignGym}', '${activeM.mId}')`, mActiveClient)).code, 'forbidden');

    // Confirm zero today check-in rows persisted for denied member check-ins
    assert.equal(
      await scalar(`SELECT count(*)::int FROM public.attendance WHERE member_id IN ('${inactiveM.mId}','${suspendedM.mId}','${expiredM.mId}','${futureM.mId}') AND check_in_date = CURRENT_DATE`),
      0
    );

    // 2. Active-status-gated operational RLS (`plans_select`, `notices_select`)
    assert.equal((await q(`SELECT id FROM public.membership_plans WHERE id = '${planA}'`, mActiveClient)).length, 1);
    assert.equal((await q(`SELECT id FROM public.notices WHERE gym_id = '${gym1}'`, mActiveClient)).length, 1);
    for (const [label, c] of [['inactive', mInactiveClient], ['suspended', mSuspendedClient], ['unlinked', noGymUser]]) {
      assert.equal((await q(`SELECT id FROM public.membership_plans WHERE id = '${planA}'`, c)).length, 0, `${label}: 0 plans`);
      assert.equal((await q(`SELECT id FROM public.notices WHERE gym_id = '${gym1}'`, c)).length, 0, `${label}: 0 notices`);
    }

    // 3. Own-record RLS via `is_member_owner` (`members`, `memberships`, `payments`, `attendance`) — document F2 decision behavior
    for (const [label, c, own] of [
      ['active', mActiveClient, activeM],
      ['inactive (F2 pending)', mInactiveClient, inactiveM],
      ['suspended (F2 pending)', mSuspendedClient, suspendedM],
    ]) {
      assert.deepEqual((await q(`SELECT id FROM public.members ORDER BY id`, c)).map((r) => r.id), [own.mId], `${label}: own member only`);
      assert.deepEqual((await q(`SELECT id FROM public.memberships ORDER BY id`, c)).map((r) => r.id), [own.msId], `${label}: own membership only`);
      assert.deepEqual((await q(`SELECT id FROM public.payments ORDER BY id`, c)).map((r) => r.id), [own.payId], `${label}: own receipt only`);
      const ownAtt = (await q(`SELECT id FROM public.attendance ORDER BY id`, c)).map((r) => r.id);
      assert.ok(ownAtt.includes(own.attId), `${label}: own attendance visible`);
      assert.equal(ownAtt.some((id) => ![own.attId].includes(id) && id === inactiveM.attId && label !== 'inactive (F2 pending)'), false, `${label}: cannot view others attendance`);
    }
    // Unlinked user cannot read any member data
    for (const tbl of ['members', 'memberships', 'payments', 'attendance']) {
      assert.equal((await q(`SELECT id FROM public.${tbl}`, noGymUser)).length, 0, `unlinked sees 0 ${tbl}`);
    }

    // 4. Stale existing connection/session loses operational privileges immediately upon status suspension
    await db.query(`UPDATE public.members SET status = 'suspended' WHERE id = '${activeM.mId}'`);
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${activeM.mId}')`, mActiveClient)).code, 'inactive');
    assert.equal((await q(`SELECT id FROM public.notices WHERE gym_id = '${gym1}'`, mActiveClient)).length, 0);
    assert.equal((await q(`SELECT id FROM public.membership_plans WHERE id = '${planA}'`, mActiveClient)).length, 0);

    await q(`UPDATE public.gym_users SET status = 'suspended' WHERE id = '${staffBGuId}'`, owner1);
    await assertDeniedRpc(`SELECT * FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, staffB, '42501', 'suspended staff B immediately denied U11');
    await assertDeniedRpc(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 100, 'cash', 'paid', CURRENT_DATE, null, 'post-suspend-key')`,
      staffB,
      '42501',
      'suspended staff B immediately denied payment write'
    );
    assert.equal((await q(`SELECT id FROM public.branches WHERE gym_id = '${gym1}'`, staffB)).length, 0);
    console.log('PASS T6-B linked-member status controls, own-history isolation, and immediate session suspension revocation');
  } finally {
    await Promise.allSettled(allClients.map((c) => c.end()));
    invoke('pg_ctl', ['-D', cluster, '-w', '-t', '12', '-m', 'fast', 'stop']);
    fs.rmSync(cluster, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
