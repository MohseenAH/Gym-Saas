// Windows-only ephemeral PostgreSQL 19.0 loopback verification for FINAL-SEC-P1 (F1 & F2).
// Exercises full migration chain + 20261218000005_final_sec_p1.sql + read-only verify + stale JWT claim sessions.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');

const toolsDir = process.env.FINAL_B_PG_TOOLS;
if (!toolsDir || !path.isAbsolute(toolsDir)) {
  throw new Error('Supply FINAL_B_PG_TOOLS with disposable local PostgreSQL binaries and pg.');
}

const { Client } = require(path.join(toolsDir, 'node_modules/pg'));
const cluster = fs.mkdtempSync(path.join(toolsDir, 'final-sec-p1-'));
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

const uid = (i) => '30000000-0000-4000-8000-' + String(i).padStart(12, '0');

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
        assert.equal(
          res.code,
          expectedCode,
          `${label}: expected SQLSTATE ${expectedCode}, got ${res.code} (${res.message})`
        );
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
    const p1Sql = read('supabase/proposals/final-sec/20261218000005_final_sec_p1.sql');
    const p1VerifySql = read('supabase/proposals/final-sec/20261218000006_final_sec_p1_verify_readonly.sql');

    // Bootstrap simulated Supabase JWT claims context (auth.uid() honors request.jwt.claims->>'sub' first)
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
        SELECT COALESCE(
          nullif(current_setting('request.jwt.claim.sub', true), '')::uuid,
          nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')::uuid
        )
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
    // Capture the actual pre-P1 definitions, ACLs and policy graph, including Storage.
    const snapshot = async () => ({
      functions: await q(`SELECT oid, pg_get_functiondef(oid) AS ddl, proowner, proacl::text
        FROM pg_proc WHERE oid IN ('public.is_member_owner(uuid,uuid)'::regprocedure,
          'public.get_member_payments_for_staff_v1(uuid,uuid)'::regprocedure) ORDER BY oid`),
      policies: await q(`SELECT * FROM pg_policies WHERE schemaname IN ('public','storage')
        ORDER BY schemaname, tablename, policyname`),
      dependencies: await q(`SELECT d.objid,d.refobjid,d.refobjsubid,d.deptype FROM pg_depend d
        WHERE classid='pg_policy'::regclass ORDER BY 1,2,3,4`),
    });
    const baseline = await snapshot();
    const oldPolicy = baseline.policies.find(p => p.tablename === 'memberships' && p.policyname === 'memberships_select');
    assert.ok(oldPolicy.qual.includes('is_member_owner'));
    assert.deepEqual(oldPolicy.roles, '{authenticated}');
    assert.equal(baseline.functions.length, 2);
    const absent = async () => {
      assert.equal(await scalar("SELECT to_regnamespace('gymapra_p1_private') IS NULL"), true);
      assert.equal(await scalar(`SELECT count(*)::int FROM pg_proc WHERE pronamespace='public'::regnamespace
        AND proname IN ('_can_staff_view_membership','get_member_servicing_summary_v1',
          'get_historical_financial_member_refs_v1','get_member_receipt_workspaces_v1','get_member_receipts_v1')`), 0);
    };
    await absent();
    // Simulated PostgREST allowlist and inherited ACL drift must fail atomically.
    const rejectMigration = async (message) => {
      const result = await outcome(db.query(p1Sql));
      await db.query('ROLLBACK');
      assert.equal(result.code, 'P0001', result.message);
      assert.equal(result.message, message);
      await absent();
    };
    await db.query("SET pgrst.db_schemas='public, gymapra_p1_private'");
    await rejectMigration('Unexpected public predicate or exposed P1 schema');
    await db.query("SET pgrst.db_schemas='public'; GRANT authenticated TO service_role");
    await rejectMigration('Unsafe P1 predicate privileges');
    await db.query('REVOKE authenticated FROM service_role');
    await db.query(p1Sql);

    // Run read-only verification script and verify expected catalog properties
    await db.query('BEGIN READ ONLY');
    const verifyRes = await db.query(p1VerifySql);
    await db.query('COMMIT');
    const fnRows = verifyRes[0].rows;
    assert.equal(fnRows.length, 7, 'Expected 7 inspected FINAL-SEC-P1 functions');
    for (const row of fnRows) {
      assert.equal(row.is_security_definer, true, `${row.function_name} must be SECURITY DEFINER`);
      assert.equal(row.public_execute, false, `${row.function_name} PUBLIC execute must be revoked`);
      assert.equal(row.anon_execute, false, `${row.function_name} anon execute must be revoked`);
      assert.equal(row.auth_execute, true, `${row.function_name} authenticated execute required`);
      assert.equal(row.schema_name, row.function_name === '_can_staff_view_membership' ? 'gymapra_p1_private' : 'public');
      assert.equal(row.owner_name, 'local_test');
      assert.equal(row.provolatile, 's');
      assert.equal(row.service_execute, ['is_member_owner', 'get_member_payments_for_staff_v1'].includes(row.function_name));
      assert.ok(
        Array.isArray(row.function_config) && row.function_config.some((c) => c === 'search_path=""' || c === 'search_path='),
        `${row.function_name} must pin search_path=''`
      );
    }
    const depRows = verifyRes[3].rows;
    assert.equal(depRows.length, 2);
    assert.deepEqual(depRows[0].policies, ['public.memberships.memberships_select']);
    assert.deepEqual(depRows[1].policies, ['public.attendance.attendance_select', 'public.members.members_select',
      'public.memberships.memberships_select', 'public.payments.payments_select']);
    assert.deepEqual(verifyRes[4].rows[0], { null_member_status_rows: '0', null_membership_gym_rows: '0', null_payment_scope_rows: '0' });
    assert.equal(verifyRes[5].rows.length, 1);
    assert.ok(Object.values(verifyRes[5].rows[0]).every(v => v === true));
    assert.deepEqual(verifyRes[6].rows, [{ visible_settings: 1, exposed_settings: 0 }]);
    const storage = (policies) => policies.filter(p => p.schemaname === 'storage' && p.tablename === 'objects');
    assert.equal(storage(baseline.policies).length, 4);
    assert.deepEqual(storage((await snapshot()).policies), storage(baseline.policies));
    for (const name of ['gyms_select', 'branches_select', 'plans_select', 'notices_select']) {
      const policy = verifyRes[1].rows.find(p => p.policyname === name);
      assert.match(policy.qual, /m\.user_id.*auth\.uid\(\).*m\.status = 'active'/s, name);
    }
    console.log('PASS R05 catalog, dependencies, inline predicates, Storage policies and inherited/exposure guards');

    // Seed isolated users & simulated JWT claims
    await db.query(`
      INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      SELECT
        ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
        'p1user' || i || '@gymapra-test.local',
        now(),
        '{}'::jsonb
      FROM generate_series(1, 16) AS i;
    `);

    const asJwtSession = async (roleName, userIdx = null) => {
      const c = await connect();
      if (userIdx !== null) {
        const claims = JSON.stringify({
          sub: uid(userIdx),
          role: roleName,
          aud: 'authenticated',
          email: `p1user${userIdx}@gymapra-test.local`,
        });
        await c.query(`SET ROLE ${roleName}`);
        await c.query(`SELECT set_config('request.jwt.claims', $1, false)`, [claims]);
        await c.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid(userIdx)]);
      } else {
        await c.query(
          `SET ROLE ${roleName};
           SELECT set_config('request.jwt.claims', '', false);
           SELECT set_config('request.jwt.claim.sub', '', false);`
        );
      }
      return c;
    };

    const anonClient = await asJwtSession('anon');
    const owner1 = await asJwtSession('authenticated', 1);
    const partner1 = await asJwtSession('authenticated', 2);
    const managerA = await asJwtSession('authenticated', 3);
    const managerB = await asJwtSession('authenticated', 4);
    const managerAB = await asJwtSession('authenticated', 5);
    const staffA = await asJwtSession('authenticated', 6);
    const staffB = await asJwtSession('authenticated', 7);
    const trainerA = await asJwtSession('authenticated', 8);
    const foreignOwner = await asJwtSession('authenticated', 9);
    const noGymUser = await asJwtSession('authenticated', 10);
    const mActiveSess = await asJwtSession('authenticated', 11);
    const mInactiveSess = await asJwtSession('authenticated', 12);
    const mSuspendedSess = await asJwtSession('authenticated', 13);
    const mSessionTransitionSess = await asJwtSession('authenticated', 14);
    const unrelatedInBSess = await asJwtSession('authenticated', 15);
    const unassignedStaff = await asJwtSession('authenticated', 16);

    const ws1 = await scalar(
      `SELECT onboard_workspace_v1('Owner P1', 'Gym P1', '919300000001', 'Branch A', null)`,
      owner1
    );
    const gym1 = ws1.gym_id;
    const branchA = ws1.branch_id;
    const branchB = await scalar(
      `INSERT INTO public.branches (gym_id, name, is_active) VALUES ('${gym1}', 'Branch B', true) RETURNING id`,
      owner1
    );
    const wsForeign = await scalar(
      `SELECT onboard_workspace_v1('Foreign P1', 'Foreign Gym P1', '919300000009', 'Foreign Main', null)`,
      foreignOwner
    );
    const foreignGym = wsForeign.gym_id;

    async function addStaff(userIdx, role, branchIds, targetGym = gym1) {
      await db.query(
        `INSERT INTO public.profiles (id, full_name) VALUES ('${uid(userIdx)}', 'Staff ${userIdx}') ON CONFLICT DO NOTHING`
      );
      const guId = await scalar(
        `INSERT INTO public.gym_users (gym_id, user_id, role, status)
         VALUES ('${targetGym}', '${uid(userIdx)}', '${role}', 'active') RETURNING id`
      );
      for (const br of branchIds) {
        await db.query(`INSERT INTO public.user_branch_access (gym_user_id, branch_id) VALUES ('${guId}', '${br}')`);
      }
    }

    await addStaff(2, 'partner', []);
    await addStaff(3, 'manager', [branchA]);
    await addStaff(4, 'manager', [branchB]);
    await addStaff(5, 'manager', [branchA, branchB]);
    await addStaff(6, 'staff', [branchA]);
    await addStaff(7, 'staff', [branchB]);
    await addStaff(8, 'trainer', [branchA]);
    await addStaff(16, 'staff', []);

    const planA = await scalar(
      `INSERT INTO public.membership_plans (branch_id, name, duration_days, price, is_active)
       VALUES ('${branchA}', 'Plan Alpha', 30, 2000, true) RETURNING id`
    );
    await scalar(
      `INSERT INTO public.membership_plans (branch_id, name, duration_days, price, is_active)
       VALUES ('${branchB}', 'Plan Beta', 30, 3000, true) RETURNING id`
    );

    // =========================================================================
    // F1 TESTS: Historical Financial Visibility + Transfer Servicing + References
    // =========================================================================
    const enrollM1 = await scalar(
      `SELECT public.quick_enroll_member_v1(
        '${gym1}', '${branchA}', 'Aarav Sharma', '919444441101', 'aarav@gymapra-test.local',
        'Sensitive member note', CURRENT_DATE, '${planA}', CURRENT_DATE, 0, 1000, 'cash', null, false, 'p1-enroll-m1'
      )`,
      staffA
    );
    const m1 = enrollM1.member_id;
    const ms1 = enrollM1.membership_id;
    const p1 = enrollM1.payment_id;
    await db.query(`UPDATE public.payments SET notes = 'INTERNAL BRANCH A RECEIPT NOTE' WHERE id = '${p1}'`);

    const p2 = (
      await scalar(
        `SELECT public.record_payment_v1(
          '${gym1}', '${branchA}', '${m1}', '${ms1}', 200, 'upi', 'pending', CURRENT_DATE, 'Branch A pending note', 'p1-pend-2'
        )`,
        staffA
      )
    ).payment_id;

    // Imported member with unknown opening dues transferred to Branch B
    const importUnknown = await scalar(
      `SELECT public.quick_import_members_v1('${gym1}', '${branchA}', '${JSON.stringify([
        { row_id: uid(801), full_name: 'Legacy Unknown', phone: '919444441102', plan_id: planA, start_date: '2026-01-01', end_date: '2026-01-31' },
      ])}')`,
      owner1
    );
    assert.equal(importUnknown[0].status, 'imported');
    const mUnknown = importUnknown[0].member_id;

    // Separate Branch B member with NO Branch A history (must never appear in Manager A historical refs)
    const mBranchBOnly = (
      await scalar(
        `SELECT public.quick_enroll_member_v1(
          '${gym1}', '${branchB}', 'Hidden Branch B Member', '919444441199', null,
          null, CURRENT_DATE, (SELECT id FROM public.membership_plans WHERE branch_id='${branchB}' LIMIT 1), CURRENT_DATE, 0, 3000, 'upi', null, false, 'p1-b-only'
        )`,
        staffB
      )
    ).member_id;

    // Transfer M1 and mUnknown from Branch A -> Branch B
    await q(`UPDATE public.members SET branch_id = '${branchB}' WHERE id IN ('${m1}', '${mUnknown}')`, owner1);

    // Destination Branch B Staff collects P3 = 500 against transferred Branch A contract MS1
    const p3 = (
      await scalar(
        `SELECT public.record_payment_v1(
          '${gym1}', '${branchB}', '${m1}', '${ms1}', 500, 'card', 'paid', CURRENT_DATE, 'Branch B collection', 'p1-b-pay-3'
        )`,
        staffB
      )
    ).payment_id;

    // 1. Original branch Manager A retains historical MS1 membership & P1/P2 payments without member profile leak
    assert.deepEqual(
      (await q(`SELECT id FROM public.members WHERE id = '${m1}'`, managerA)),
      [],
      'Manager A cannot view transferred M1 profile directly'
    );
    assert.deepEqual(
      (await q(`SELECT id FROM public.memberships WHERE member_id = '${m1}'`, managerA)).map((r) => r.id),
      [ms1],
      'Manager A retains historical Branch A MS1 contract via _can_staff_view_membership'
    );
    assert.deepEqual(
      (await q(`SELECT id FROM public.payments WHERE member_id = '${m1}' ORDER BY id`, managerA)).map((r) => r.id),
      [p1, p2].sort(),
      'Manager A sees only Branch A P1 & P2 directly'
    );
    assert.deepEqual(
      (await q(`SELECT id, notes FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}') ORDER BY id`, managerA)).map((r) => r.id),
      [p1, p2].sort(),
      'Manager A sees only Branch A P1 & P2 via U11 RPC (never Branch B P3)'
    );
    // Original Branch A manager receives authorized personal label and UUID display reference ONLY for transferred M1, NOT unrelated Branch B member
    const histRefsA = await q(
      `SELECT * FROM public.get_historical_financial_member_refs_v1('${gym1}', ARRAY['${m1}'::uuid, '${mBranchBOnly}'::uuid])`,
      managerA
    );
    assert.equal(histRefsA.length, 1);
    assert.deepEqual(Object.keys(histRefsA[0]).sort(), ['is_transferred', 'member_id', 'member_label', 'reference_code']);
    assert.equal(histRefsA[0].member_id, m1);
    assert.equal(histRefsA[0].member_label, 'Aarav Sharma');
    assert.equal(histRefsA[0].reference_code, '#' + m1.slice(0, 8).toUpperCase());
    await db.query(`UPDATE public.members SET phone='919444449999' WHERE id='${m1}'`);
    assert.deepEqual(await q(`SELECT * FROM public.get_historical_financial_member_refs_v1('${gym1}', ARRAY['${m1}'::uuid])`, managerA), histRefsA);
    assert.equal(histRefsA[0].is_transferred, true);
    // Original Manager A cannot call destination servicing summary for transferred member
    await assertDeniedRpc(`SELECT * FROM public.get_member_servicing_summary_v1('${gym1}', '${m1}')`, managerA, '42501', 'Manager A denied servicing summary after transfer');

    // 2. Destination Branch B Staff & Manager B: cannot read P1/P2 or raw Branch A MS1, YET get exact aggregated servicing summary
    assert.deepEqual(
      (await q(`SELECT id FROM public.payments WHERE member_id = '${m1}'`, managerB)).map((r) => r.id),
      [p3],
      'Manager B sees ONLY Branch B P3 directly'
    );
    assert.deepEqual(
      (await q(`SELECT id FROM public.memberships WHERE member_id = '${m1}'`, managerB)),
      [],
      'Manager B does not get raw Branch A MS1 via memberships_select'
    );
    for (const [label, c] of [['staffB', staffB], ['managerB', managerB]]) {
      const rpcPay = await q(`SELECT id, notes FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, c);
      assert.deepEqual(rpcPay.map((r) => r.id), [p3], `${label}: U11 returns ONLY Branch B payment P3`);
      assert.equal(rpcPay.some((r) => (r.notes || '').includes('INTERNAL BRANCH A')), false, `${label}: zero Branch A notes exposed`);

      const summary = await q(`SELECT * FROM public.get_member_servicing_summary_v1('${gym1}', '${m1}')`, c);
      assert.equal(summary.length, 1);
      assert.equal(summary[0].membership_id, ms1);
      assert.equal(Number(summary[0].agreed_fee), 2000);
      assert.equal(Number(summary[0].verified_paid_total), 1500, 'Aggregates Branch A 1000 + Branch B 500');
      assert.equal(Number(summary[0].remaining_due), 500, 'Accurate post-transfer remaining due = 500');
      assert.equal(summary[0].is_balance_known, true);
      assert.equal(summary[0].is_transferred_contract, true);

      const unknownSum = await q(`SELECT * FROM public.get_member_servicing_summary_v1('${gym1}', '${mUnknown}')`, c);
      assert.equal(unknownSum[0].is_balance_known, false, 'Preserves unknown imported dues');
      assert.equal(unknownSum[0].remaining_due, null);
    }

    // 3. Owner, Partner, Dual-Branch Manager AB retain full visibility & dues accuracy
    for (const [label, c] of [['owner1', owner1], ['partner1', partner1], ['managerAB', managerAB]]) {
      assert.equal((await q(`SELECT id FROM public.payments WHERE member_id = '${m1}'`, c)).length, 3, `${label}: all 3 payments`);
      assert.equal((await q(`SELECT id FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, c)).length, 3, `${label}: U11 all 3`);
      assert.deepEqual((await q(`SELECT id FROM public.memberships WHERE member_id = '${m1}'`, c)).map((r) => r.id), [ms1], `${label}: MS1`);
    }

    // 4. Concurrent payment collection + idempotency post-transfer
    await assertDeniedRpc(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 500.01, 'cash', 'paid', CURRENT_DATE, null, 'p1-overpay')`,
      staffB,
      '22023',
      'rejects overpayment above 500 across cross-branch history'
    );
    // Hold the winner open. A second actor uses a distinct key and must wait for
    // the same contract, then see the committed payment before deciding eligibility.
    const settle = (key) => `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}',
      500, 'cash', 'paid', CURRENT_DATE, 'Final settle', '${key}')`;
    assert.notEqual(staffB.processID, managerB.processID);
    await staffB.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    let finalPayRes, committed = false;
    try {
      finalPayRes = await scalar(settle('p1-settle'), staffB);
      const competing = outcome(managerB.query(settle('p1-rival')));
      const deadline = Date.now() + 5000;
      let waiting = false;
      while (!waiting && Date.now() < deadline) {
        waiting = await scalar(`SELECT ${staffB.processID} = ANY(pg_blocking_pids(${managerB.processID}))`);
      }
      assert.ok(waiting, 'independent collector did not block behind the winning session');
      await staffB.query('COMMIT');
      committed = true;
      const loser = await competing;
      assert.equal(loser.code, '22023', loser.message);
      assert.match(loser.message, /exceeds known outstanding dues/);
    } finally {
      if (!committed) await staffB.query('ROLLBACK');
    }
    assert.equal(finalPayRes.is_duplicate, false);
    const idempReplay = await scalar(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 500, 'cash', 'paid', CURRENT_DATE, 'Final settle', 'p1-settle')`,
      staffB
    );
    assert.equal(idempReplay.is_duplicate, true);
    assert.equal(idempReplay.payment_id, finalPayRes.payment_id);
    await assertDeniedRpc(
      `SELECT public.record_payment_v1('${gym1}', '${branchB}', '${m1}', '${ms1}', 10, 'cash', 'paid', CURRENT_DATE, null, 'p1-over-zero')`,
      managerB,
      '22023',
      'rejects additional payment once cross-branch dues reach 0'
    );
    assert.equal(Number((await q(`SELECT remaining_due FROM public.get_member_servicing_summary_v1('${gym1}', '${m1}')`, staffB))[0].remaining_due), 0);

    const ledger = await q(`SELECT id, payment_status, amount, branch_id FROM public.payments
      WHERE membership_id='${ms1}' ORDER BY amount, id`);
    assert.deepEqual(ledger, [
      { id:p2, payment_status:'pending', amount:'200.00', branch_id:branchA },
      { id:p3, payment_status:'paid', amount:'500.00', branch_id:branchB },
      { id:finalPayRes.payment_id, payment_status:'paid', amount:'500.00', branch_id:branchB },
      { id:p1, payment_status:'partial', amount:'1000.00', branch_id:branchA },
    ].sort((a,b) => Number(a.amount)-Number(b.amount) || a.id.localeCompare(b.id)));
    assert.deepEqual(await q(`SELECT verified_paid::text, remaining_due::numeric(12,2)::text
      FROM public._compute_membership_due_locked('${ms1}')`), [{ verified_paid:'2000.00', remaining_due:'0.00' }]);
    console.log('PASS R03 observed blocking, one 500 settlement, rival 22023, replay same ID, 2000 verified, 200 pending, 0 due');

    // R04. Distinct expected values plus equality against the actual locked calculator.
    // Seed historical cases with production triggers enabled. Every summary executes
    // in a read-only transaction on a different session from the locking calculator.
    const terms = [
      // imported, agreed, opening paid, opening due, expected due after 10.02 verified
      [false, '100.045', null, null, '90.03'],
      [false, null, null, null, '1989.98'],
      [false, '200.00', '12.10', null, '177.88'],
      [true, '100.04', '10.01', null, '80.01'],
      [true, '100.00', '25.00', '48.03', '38.01'],
      [true, null, null, '9.99', '0.00'],
      [true, '100.00', null, null, null],
      [true, null, '12.03', null, null],
      [true, null, null, null, null],
    ];
    const fixtures = new Map();
    for (const [i, [imported, agreed, paid, due, expected]] of terms.entries()) {
      const id = (await db.query(`INSERT INTO public.memberships
        (gym_id, branch_id, member_id, plan_id, start_date, end_date, status, is_imported,
         agreed_fee, opening_paid_amount, opening_due_amount)
        VALUES ($1,$2,$3,$4,current_date-60-$5::int,current_date-31-$5::int,'expired',$6,$7,$8,$9)
        RETURNING id`, [gym1,branchA,mUnknown,planA,31*i,imported,agreed,paid,due])).rows[0].id;
      fixtures.set(id, expected);
      await db.query(`INSERT INTO public.payments
        (gym_id,branch_id,member_id,membership_id,amount,payment_method,payment_status,status,created_by)
        SELECT $1,$2,$3,$4,v.amount,'cash',v.state,v.state,$5 FROM
          (VALUES ('paid',7.005),('partial',3.01),('pending',19),('refunded',31),('rejected',71)) v(state,amount)`,
      [gym1,branchB,mUnknown,id,uid(7)]);
    }
    await staffB.query('BEGIN READ ONLY');
    try {
      const summaries = await q(`SELECT membership_id,verified_paid_total,remaining_due::numeric(12,2) AS remaining_due,
        is_balance_known, agreed_fee, opening_paid_amount, opening_due_amount
        FROM public.get_member_servicing_summary_v1('${gym1}','${mUnknown}')`, staffB);
      assert.equal(summaries.length, terms.length + 1);
      assert.equal(new Set(summaries.map(r => r.membership_id)).size, summaries.length);
      for (const summary of summaries) {
        const id = summary.membership_id;
        const locked = await q(`SELECT membership_id, verified_paid AS verified_paid_total,
          remaining_due::numeric(12,2) AS remaining_due, NOT is_unknown_history AS is_balance_known,
          agreed_fee, opening_paid AS opening_paid_amount, opening_due AS opening_due_amount
          FROM public._compute_membership_due_locked('${id}')`);
        assert.deepEqual(locked, [summary]);
        assert.equal(summary.verified_paid_total, fixtures.has(id) ? '10.02' : '0.00');
        assert.equal(summary.remaining_due, fixtures.get(id) ?? null);
        assert.equal(summary.is_balance_known, summary.remaining_due !== null);
      }
    } finally {
      await staffB.query('ROLLBACK');
    }
    console.log('PASS R04 10/10 transferred contracts, all five payment statuses, rounding, opening terms and unknowns');

    // 5. Out-of-scope F1 actors denied cleanly
    for (const [label, c] of [
      ['trainerA', trainerA],
      ['unassignedStaff', unassignedStaff],
      ['foreignOwner', foreignOwner],
      ['noGymUser', noGymUser],
      ['anonClient', anonClient],
    ]) {
      await assertDeniedRpc(`SELECT * FROM public.get_member_servicing_summary_v1('${gym1}', '${m1}')`, c, '42501', `${label}: servicing summary denied`);
      await assertDeniedRpc(`SELECT * FROM public.get_member_payments_for_staff_v1('${gym1}', '${m1}')`, c, '42501', `${label}: U11 denied`);
      await assertDeniedRpc(`SELECT * FROM public.get_historical_financial_member_refs_v1('${gym1}', ARRAY['${m1}'::uuid])`, c, '42501', `${label}: hist refs denied`);
    }
    console.log('PASS F1: non-recursive historical memberships, branch-scoped payments, cross-branch summary/dues, phone-independent references');

    // =========================================================================
    // F2 TESTS: Active vs Inactive vs Suspended Status Enforcement + Stale JWT Claim Transitions
    // =========================================================================
    async function seedMemberIdentity(userIdx, status, secretNote) {
      await db.query(`INSERT INTO public.profiles (id, full_name) VALUES ('${uid(userIdx)}', 'Portal User ${userIdx}') ON CONFLICT DO NOTHING`);
      const mId = await scalar(`
        INSERT INTO public.members (gym_id, branch_id, user_id, full_name, phone, email, status)
        VALUES ('${gym1}', '${branchA}', '${uid(userIdx)}', 'Portal User ${userIdx}', '9195555500${userIdx}', 'member${userIdx}@gymapra-test.local', '${status}')
        RETURNING id
      `);
      const msId = await scalar(`
        INSERT INTO public.memberships (gym_id, branch_id, member_id, plan_id, start_date, end_date, status, agreed_fee)
        VALUES ('${gym1}', '${branchA}', '${mId}', '${planA}', CURRENT_DATE - interval '5 days', CURRENT_DATE + interval '25 days', 'active', 2000)
        RETURNING id
      `);
      const payId = await scalar(`
        INSERT INTO public.payments (gym_id, branch_id, member_id, membership_id, amount, payment_method, payment_status, status, payment_date, notes, created_by, idempotency_key)
        VALUES ('${gym1}', '${branchA}', '${mId}', '${msId}', 2000, 'upi', 'paid', 'paid', CURRENT_DATE - 2, '${secretNote}', '${uid(6)}', 'f2-pay-${userIdx}')
        RETURNING id
      `);
      await db.query(`
        INSERT INTO public.attendance (gym_id, branch_id, member_id, check_in_date, check_in_method)
        VALUES ('${gym1}', '${branchA}', '${mId}', CURRENT_DATE - 1, 'member_portal')
      `);
      return { mId, msId, payId };
    }

    const activeM = await seedMemberIdentity(11, 'active', 'SECRET STAFF NOTE active');
    const inactiveM = await seedMemberIdentity(12, 'inactive', 'SECRET STAFF NOTE inactive UTR-999');
    const suspendedM = await seedMemberIdentity(13, 'suspended', 'SECRET STAFF NOTE suspended');
    const transitionM = await seedMemberIdentity(14, 'active', 'SECRET STAFF NOTE transition UTR-777');
    await seedMemberIdentity(15, 'active', 'OTHER MEMBER NOTE');

    await q(
      `INSERT INTO public.notices (gym_id, branch_id, title, content, is_active, published_at, expires_at, created_by)
       VALUES ('${gym1}', '${branchA}', 'Member Notice', 'Open today', true, now() - interval '1 hour', now() + interval '1 day', '${uid(1)}')`,
      owner1
    );

    const directTableCounts = async (client, label) => {
      const counts = {
        gyms: (await q(`SELECT id FROM public.gyms WHERE id = '${gym1}'`, client)).length,
        branches: (await q(`SELECT id FROM public.branches WHERE gym_id = '${gym1}'`, client)).length,
        members: (await q(`SELECT id FROM public.members`, client)).length,
        plans: (await q(`SELECT id FROM public.membership_plans WHERE id = '${planA}'`, client)).length,
        memberships: (await q(`SELECT id FROM public.memberships`, client)).length,
        payments: (await q(`SELECT id FROM public.payments`, client)).length,
        attendance: (await q(`SELECT id FROM public.attendance`, client)).length,
        notices: (await q(`SELECT id FROM public.notices WHERE gym_id = '${gym1}'`, client)).length,
      };
      return { label, counts };
    };

    // 1. Active member retains normal self-access across all 8 tables & self-checkin
    const activeCounts = (await directTableCounts(mActiveSess, 'active')).counts;
    assert.deepEqual(activeCounts, {
      gyms: 1,
      branches: 1,
      members: 1,
      plans: 1,
      memberships: 1,
      payments: 1,
      attendance: 1,
      notices: 1,
    });
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${activeM.mId}')`, mActiveSess)).success, true);

    // 2. Inactive member: ZERO direct rows across all 8 tables, check-in denied, ONLY allowlisted receipts via get_member_receipts_v1
    const inactiveCounts = (await directTableCounts(mInactiveSess, 'inactive')).counts;
    assert.deepEqual(inactiveCounts, {
      gyms: 0,
      branches: 0,
      members: 0,
      plans: 0,
      memberships: 0,
      payments: 0,
      attendance: 0,
      notices: 0,
    });
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${inactiveM.mId}')`, mInactiveSess)).code, 'inactive');

    const inactiveWorkspaces = await q(`SELECT * FROM public.get_member_receipt_workspaces_v1()`, mInactiveSess);
    assert.deepEqual(inactiveWorkspaces, [{ gym_id: gym1, gym_name: 'Gym P1', member_status: 'inactive' }]);

    const inactiveReceipts = await q(`SELECT * FROM public.get_member_receipts_v1('${gym1}')`, mInactiveSess);
    assert.equal(inactiveReceipts.length, 1);
    const r = inactiveReceipts[0];
    assert.deepEqual(Object.keys(r).sort(), [
      'amount',
      'currency',
      'gym_name',
      'membership_end_date',
      'membership_start_date',
      'payment_date',
      'payment_id',
      'payment_method',
      'payment_status',
      'plan_name',
      'receipt_number',
    ]);
    assert.equal(r.payment_id, inactiveM.payId);
    assert.equal(r.currency, 'INR');
    assert.equal(r.gym_name, 'Gym P1');
    assert.equal(r.plan_name, 'Plan Alpha');
    assert.equal(JSON.stringify(r).includes('SECRET STAFF NOTE'), false, 'Notes & UTR strictly excluded');
    await assertDeniedRpc(`SELECT * FROM public.get_member_receipts_v1('${foreignGym}')`, mInactiveSess, '42501', 'inactive cannot query foreign gym receipts');

    // 3. Suspended member: ZERO direct rows, check-in denied, workspaces empty, receipt RPC rejected with 42501
    const suspendedCounts = (await directTableCounts(mSuspendedSess, 'suspended')).counts;
    assert.deepEqual(suspendedCounts, {
      gyms: 0,
      branches: 0,
      members: 0,
      plans: 0,
      memberships: 0,
      payments: 0,
      attendance: 0,
      notices: 0,
    });
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${suspendedM.mId}')`, mSuspendedSess)).code, 'inactive');
    assert.equal((await q(`SELECT * FROM public.get_member_receipt_workspaces_v1()`, mSuspendedSess)).length, 0);
    await assertDeniedRpc(`SELECT * FROM public.get_member_receipts_v1('${gym1}')`, mSuspendedSess, '42501', 'suspended member denied receipt RPC');
    const otherReceipts = await q(`SELECT * FROM public.get_member_receipts_v1('${gym1}')`, unrelatedInBSess);
    assert.equal(otherReceipts.length, 1);
    assert.notEqual(otherReceipts[0].payment_id, inactiveM.payId);
    assert.notEqual(otherReceipts[0].payment_id, suspendedM.payId);
    await assertDeniedRpc(`SELECT * FROM public.get_member_receipts_v1('${gym1}')`, noGymUser, '42501', 'unlinked user denied receipt RPC');
    await assertDeniedRpc(`SELECT * FROM public.get_member_receipts_v1('${gym1}')`, anonClient, '42501', 'anon denied receipt RPC');

    // 4. Addendum E — Stale session enforcement WITHOUT refreshing JWT claims or re-connecting
    // Step 4a: Start as active member session (has full access)
    assert.equal((await directTableCounts(mSessionTransitionSess, 'before-transition')).counts.payments, 1);

    // Step 4b: Privileged transaction commits transition active -> inactive
    await db.query(`UPDATE public.members SET status = 'inactive' WHERE id = '${transitionM.mId}'`);
    assert.deepEqual((await directTableCounts(mSessionTransitionSess, 'after-inactive')).counts, {
      gyms: 0,
      branches: 0,
      members: 0,
      plans: 0,
      memberships: 0,
      payments: 0,
      attendance: 0,
      notices: 0,
    });
    assert.equal((await scalar(`SELECT public.member_self_checkin_v1('${gym1}', '${transitionM.mId}')`, mSessionTransitionSess)).code, 'inactive');
    const transitionReceipts = await q(`SELECT * FROM public.get_member_receipts_v1('${gym1}')`, mSessionTransitionSess);
    assert.equal(transitionReceipts.length, 1);
    assert.equal(transitionReceipts[0].payment_id, transitionM.payId);

    // Step 4c: Privileged transaction commits transition inactive -> suspended on same session without token refresh
    await db.query(`UPDATE public.members SET status = 'suspended' WHERE id = '${transitionM.mId}'`);
    assert.deepEqual((await directTableCounts(mSessionTransitionSess, 'after-suspended')).counts, {
      gyms: 0,
      branches: 0,
      members: 0,
      plans: 0,
      memberships: 0,
      payments: 0,
      attendance: 0,
      notices: 0,
    });
    assert.equal((await q(`SELECT * FROM public.get_member_receipt_workspaces_v1()`, mSessionTransitionSess)).length, 0);
    await assertDeniedRpc(`SELECT * FROM public.get_member_receipts_v1('${gym1}')`, mSessionTransitionSess, '42501', 'stale session loses receipt RPC immediately upon suspension');

    console.log('PASS F2: active/inactive/suspended status enforcement across direct RLS, receipt allowlist RPC, and stale JWT sessions');

    // A membership ID alone identifies the real policy row. No client-chosen tuple.
    const predicate = (id, actor) => scalar(`SELECT gymapra_p1_private._can_staff_view_membership('${id}')`, actor);
    const bOnlyContract = await scalar(`SELECT id FROM memberships WHERE member_id='${mBranchBOnly}'`);
    assert.equal(await predicate(ms1, managerA), true);
    assert.equal(await predicate(bOnlyContract, managerA), false);
    for (const c of [managerB, staffB, trainerA, foreignOwner, noGymUser, unassignedStaff, mActiveSess]) {
      for (const id of [ms1, m1, uid(888)]) assert.equal(await predicate(id, c), false);
    }
    for (const c of [anonClient, await asJwtSession('service_role')]) {
      await assertDeniedRpc(`SELECT gymapra_p1_private._can_staff_view_membership('${ms1}')`, c, '42501', 'private schema');
    }
    assert.equal(await scalar(`SELECT is_member_owner('${activeM.mId}', '${uid(11)}')`, mActiveSess), true);
    assert.equal(await scalar(`SELECT is_member_owner('${activeM.mId}', '${uid(11)}')`, mInactiveSess), false);
    for (const [gym,member] of [[foreignGym,m1],[gym1,uid(887)]]) {
      for (const fn of ['get_member_payments_for_staff_v1','get_member_servicing_summary_v1']) {
        await assertDeniedRpc(`SELECT * FROM public.${fn}('${gym}','${member}')`, owner1, '42501', 'mismatched resource');
      }
      assert.deepEqual(await q(`SELECT * FROM get_historical_financial_member_refs_v1('${gym}',ARRAY['${member}'::uuid])`,
        gym === foreignGym ? foreignOwner : owner1), []);
    }
    // An independent owner grant survives suspension of the same user's portal link.
    const dual = await seedMemberIdentity(1, 'suspended', 'dual owner member');
    assert.equal(await scalar(`SELECT is_member_owner('${dual.mId}', '${uid(1)}')`, owner1), false);
    assert.deepEqual(await q('SELECT * FROM get_member_receipt_workspaces_v1()', owner1), []);
    await assertDeniedRpc(`SELECT * FROM get_member_receipts_v1('${gym1}')`, owner1, '42501', 'dual portal');
    assert.equal((await scalar(`SELECT member_self_checkin_v1('${gym1}','${dual.mId}')`, owner1)).code, 'inactive');
    assert.equal(await scalar(`SELECT is_gym_owner('${gym1}','${uid(1)}')`, owner1), true);
    assert.equal(await scalar(`SELECT id FROM memberships WHERE id='${dual.msId}'`, owner1), dual.msId);
    assert.equal(await scalar(`SELECT id FROM get_member_payments_for_staff_v1('${gym1}','${dual.mId}')`, owner1), dual.payId);
    assert.equal((await scalar(`SELECT workspace_entitlements_v1('${gym1}')`, owner1)).tier, 'starter');

    // Exercise all four SELECT policies on real PostgreSQL rows in the local Storage stub.
    const expense = uid(880);
    const avatar = `${gym1}/${activeM.mId}/${uid(881)}.webp`;
    const receipt = `${gym1}/${expense}/${uid(882)}.webp`;
    await db.query(`INSERT INTO storage.objects(bucket_id,name) VALUES
      ('member-avatars','${avatar}'), ('expense-receipts','${receipt}'),
      ('gym-assets','${gym1}/logos/${uid(883)}.webp'), ('profile-avatars','${uid(1)}/${uid(884)}.webp');
      UPDATE members SET avatar_url='${avatar}' WHERE id='${activeM.mId}';
      INSERT INTO expenses(id,gym_id,branch_id,category,amount,receipt_url,created_by)
        VALUES ('${expense}','${gym1}','${branchA}','rent',100,'${receipt}','${uid(1)}')`);
    for (const [actor, expected] of [
      [owner1, ['expense-receipts','gym-assets','member-avatars','profile-avatars']],
      [managerA, ['expense-receipts','gym-assets','member-avatars']],
      [trainerA, ['gym-assets','member-avatars']], [staffA, ['gym-assets','member-avatars']],
      [managerB, ['gym-assets']], [mActiveSess, []], [mInactiveSess, []], [mSuspendedSess, []], [foreignOwner, []],
    ]) {
      assert.deepEqual((await q('SELECT bucket_id FROM storage.objects ORDER BY bucket_id', actor)).map(r => r.bucket_id), expected);
    }
    console.log('PASS R05 contract-bound identifiers, dual owner/suspension, staff and four Storage SELECT policies');

    // R01. Restore both original definitions and ALTER the existing policy in place.
    // Restrictive drops must fail if any dependency is still present.
    await db.query("BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'");
    for (const fn of baseline.functions) await db.query(fn.ddl);
    await db.query(`ALTER POLICY memberships_select ON public.memberships TO authenticated USING (${oldPolicy.qual});
      DROP FUNCTION gymapra_p1_private._can_staff_view_membership(uuid) RESTRICT;
      DROP SCHEMA gymapra_p1_private RESTRICT;
      DROP FUNCTION public.get_member_servicing_summary_v1(uuid,uuid) RESTRICT;
      DROP FUNCTION public.get_historical_financial_member_refs_v1(uuid,uuid[]) RESTRICT;
      DROP FUNCTION public.get_member_receipt_workspaces_v1() RESTRICT;
      DROP FUNCTION public.get_member_receipts_v1(uuid) RESTRICT;`);
    await absent();
    assert.deepEqual(await snapshot(), baseline);
    await db.query('COMMIT');
    assert.deepEqual(await snapshot(), baseline);
    assert.equal(await scalar(`SELECT id FROM public.memberships WHERE id='${ms1}'`, owner1), ms1);
    assert.deepEqual(await q(`SELECT id FROM public.memberships WHERE id='${ms1}'`, managerA), []);
    assert.equal(await scalar(`SELECT id FROM public.memberships WHERE id='${inactiveM.msId}'`, mInactiveSess), inactiveM.msId);
    await db.query(p1Sql);
    assert.equal(await scalar(`SELECT id FROM public.memberships WHERE id='${ms1}'`, managerA), ms1);
    assert.deepEqual(await q(`SELECT id FROM public.memberships WHERE id='${inactiveM.msId}'`, mInactiveSess), []);
    console.log('PASS R01 inverse catalog equality before/after commit, policy retained, forward replay on disposable data');
  } finally {
    await Promise.allSettled(allClients.map((c) => c.end()));
    invoke('pg_ctl', ['-D', cluster, '-w', '-t', '12', '-m', 'fast', 'stop']);
    fs.rmSync(cluster, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
