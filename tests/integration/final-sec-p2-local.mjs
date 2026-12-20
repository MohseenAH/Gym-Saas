// P2-only loopback cluster. Local fixture bootstrap follows the P1 schema scaffold.
// No shared harness mutations, API keys, dotenv files or remote server settings.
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
const cluster = fs.mkdtempSync(path.join(toolsDir, 'final-sec-p2-'));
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
  let started = false;
  try {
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
    started = true;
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

    assert.equal(require('node:crypto').createHash('sha256').update(p1Sql).digest('hex'),
      '4ad8abd54ddbf105fe65af7de3f09d3ed97f6561318a71a9f1e11bd76838960d', 'unexpected P1 bytes');

    // Bootstrap simulated Supabase JWT claims context (auth.uid() honors request.jwt.claims->>'sub' first)
    await db.query(`
      CREATE ROLE anon;
      CREATE ROLE p2_inherited;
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
    await db.query(p1Sql);
    const core = 'supabase/proposals/final-core/';
    await db.query(read(core + '20261218000011_attendance_grace.sql'));
    const checkGrace = async () => {
      const checks = await q(read(core + '20261218000012_attendance_grace_verify_readonly.sql'));
      assert.deepEqual(checks.map(row => row.ok), [true, true], JSON.stringify(checks));
    };
    await checkGrace();
    const inventory = await db.query(read(core + "inspect_release_readonly.sql"));
    const sections = inventory.filter(r => r.command === "SELECT");
    assert.equal(sections[0].rows[0].read_only, "on");
    assert.equal(sections.at(-1).rows.filter(b => !b.public).length, 4);
    // The local master schema omits hosted default table ACLs. Model the recorded
    // post-FINAL-B Storage grant explicitly, without granting other tables.
    await db.query("GRANT ALL ON public.storage_orphans TO service_role; SET pgrst.db_schemas='public'");
    const base = 'supabase/proposals/final-sec/p2/';
    const load = file => read(base + file);
    const a = load('20261218000007_final_sec_p2a.sql');
    const inverseA = load('recovery/p2a_inverse.sql');
    const verify = async (file, lengths) => {
      await db.query('BEGIN READ ONLY');
      try {
        const result = await db.query(load(file));
        assert.deepEqual(result.map(r => r.rows.length), lengths);
        for (const set of result) {
          for (const row of set.rows) assert.equal(row.ok, true, JSON.stringify(row));
        }
      } finally {
        await db.query('ROLLBACK');
      }
    };
    const snapshot = () => q(`
      SELECT oid, pg_get_functiondef(oid) ddl, proowner, proacl::text acl
      FROM pg_proc WHERE pronamespace IN ('public'::regnamespace,'gymapra_p1_private'::regnamespace)
        AND prokind = 'f'
      UNION ALL SELECT oid,relname::text,relowner,relacl::text FROM pg_class WHERE relname='storage_orphans'
      UNION ALL SELECT oid,pg_get_expr(polqual,polrelid),polrelid,pg_get_expr(polwithcheck,polrelid)
        FROM pg_policy ORDER BY 1,2`);
    const reject = async (sql, message) => {
      const before = await snapshot();
      const result = await outcome(db.query(sql));
      await db.query('ROLLBACK');
      assert.equal(result.code,'P0001',result.message);
      assert.match(result.message,message);
      assert.deepEqual(await snapshot(),before);
    };
    const pre = await snapshot();
    await db.query('GRANT p2_inherited TO authenticated; GRANT EXECUTE ON FUNCTION public.create_owner_account(text,text,text) TO p2_inherited');
    await reject(a,/effective rights mismatch/);
    await db.query('REVOKE EXECUTE ON FUNCTION public.create_owner_account(text,text,text) FROM p2_inherited; REVOKE p2_inherited FROM authenticated');
    await db.query('GRANT p2_inherited TO service_role; GRANT REFERENCES ON public.storage_orphans TO p2_inherited');
    await reject(a,/effective rights mismatch/);
    await db.query('REVOKE REFERENCES ON public.storage_orphans FROM p2_inherited; REVOKE p2_inherited FROM service_role');
    await db.query(a);
    const verifyA = () => verify('20261218000008_final_sec_p2a_verify_readonly.sql',[6,8,5]);
    await verifyA();
    await db.query(inverseA);
    assert.deepEqual(await snapshot(),pre);
    await db.query(a);
    await verifyA();
    console.log('PASS A: catalog, inherited grants, atomic rejection, inverse and replay');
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

    const service = await asJwtSession('service_role');
    const anonClient = await asJwtSession('anon');
    const owner1 = await asJwtSession('authenticated', 1);
    const canonical = "SELECT onboard_workspace_v1('Owner', 'P2 Gym', '919300000001', 'North', null)";
    const constructors = ['create_owner_account','create_owner_account_v2'];
    for (const name of constructors) {
      const call = `SELECT public.${name}('Owner','P2 Gym',null)`;
      for (const c of [owner1, anonClient]) {
        const denial = await assertDeniedRpc(call,c,'42501',name);
        assert.match(denial.message,/permission denied for function/);
      }
    }
    await db.query(`UPDATE auth.users SET email_confirmed_at=null WHERE id='${uid(1)}'`);
    await assertDeniedRpc(canonical, owner1, '42501','unverified');
    await db.query(`UPDATE auth.users SET email_confirmed_at=now() WHERE id='${uid(1)}'`);
    await assertDeniedRpc(canonical.replace('null)',"'invalid')"),owner1,'22023','invalid bundled pilot');
    for (const table of ['accounts','gyms','branches','gym_users','profiles']) {
      assert.equal(await scalar('SELECT count(*)::int FROM '+table),0);
    }
    const retry = await asJwtSession('authenticated',1);
    const [workspace,repeated] = await Promise.all([scalar(canonical,owner1),scalar(canonical,retry)]);
    assert.deepEqual(workspace,repeated);
    const {gym_id:g,branch_id:br} = workspace;
    assert.equal(await scalar(`SELECT count(*)::int FROM accounts WHERE owner_id='${uid(1)}'
      AND subscription_tier='starter' AND trial_ends_at-created_at=interval '14 days'`),1);
    assert.equal(await scalar("SELECT count(*)::int FROM branches WHERE name='North'"),1);
    assert.equal(await scalar('SELECT count(*)::int FROM gyms'),1);
    const queueId = await scalar(`INSERT INTO storage_orphans(bucket_id,object_path,gym_id,entity_type,entity_id,reason)
      VALUES ('gym-assets','p2-fixture','${g}','gym_logo','${g}','test') RETURNING id`, service);
    const queueRow = `storage_orphans WHERE id='${queueId}'`;
    for (const c of [anonClient,owner1]) await assertDeniedRpc('SELECT * FROM '+queueRow,c,'42501','queue');
    assert.equal(await scalar('SELECT status FROM '+queueRow,service),'pending');
    assert.equal(await scalar(`UPDATE storage_orphans SET retry_count=1 WHERE id='${queueId}' RETURNING retry_count`, service),1);
    assert.equal(await scalar('DELETE FROM '+queueRow+' RETURNING id', service),queueId);
    assert.equal(await scalar('SELECT count(*)::int FROM '+queueRow),0);
    const preview = async () => {
      for (const c of [anonClient,owner1]) {
        for (const token of ['missing','a'.repeat(64)]) {
          const value = await scalar(`SELECT verify_invitation_token('${token}')`, c);
          assert.equal(value.valid,token.length === 64);
          assert.deepEqual(await scalar(`SELECT verify_invitation_token_v2('${token}')`, c),value);
          if (value.valid) assert.deepEqual(Object.keys(value).sort(),['gym_name','role','type','valid']);
        }
      }
    };
    await db.query(`INSERT INTO invitations(gym_id,type,email,role,branch_ids,invited_by,token_hash,status,expires_at)
      VALUES ('${g}','staff','p1user2@gymapra-test.local','staff',ARRAY['${br}'::uuid],'${uid(1)}',
      repeat('a',64),'pending',now()+interval '1 day')`);
    await preview();
    console.log('PASS A: direct denials, canonical trial + concurrent retry, invalid pilot rollback, queue CRUD, both preview paths');
    const b = load('20261218000009_final_sec_p2b.sql');
    const inverseB = load('recovery/p2b_inverse.sql');
    const verifyB = () => verify('20261218000010_final_sec_p2b_verify_readonly.sql',[35,10,1,1]);
    const beforeB = await snapshot();
    const policyGraph = () => q(`SELECT d.objid,d.refobjid FROM pg_depend d
      WHERE d.classid='pg_policy'::regclass AND d.refclassid='pg_proc'::regclass ORDER BY 1,2`);
    const links = await policyGraph();
    await db.query("SET pgrst.db_schemas='public,gymapra_p1_private'");
    await reject(b,/private schema listed/);
    await db.query("SET pgrst.db_schemas='public'; GRANT EXECUTE ON FUNCTION public.is_gym_staff(uuid,uuid) TO anon");
    await reject(b,/unexpected ACL/);
    await db.query('REVOKE EXECUTE ON FUNCTION public.is_gym_staff(uuid,uuid) FROM anon');
    // Simulate an incorrect final output digest in memory only. This fails after
    // schema changes and earlier rewrites, so rollback must restore the whole graph.
    const digests = [...b.matchAll(/'[0-9a-f]{64}'/g)];
    assert.equal(digests.length,70);
    const last = digests.at(-1);
    const broken = b.slice(0,last.index) + "'"+'0'.repeat(64)+"'" + b.slice(last.index+last[0].length);
    await reject(broken,/unexpected rewrite/);
    assert.deepEqual(await policyGraph(),links);
    await db.query(b);
    await verifyB();
    await verifyA();
    await preview();
    assert.deepEqual(await policyGraph(),links);
    assert.deepEqual(await scalar(canonical,owner1),workspace);
    await db.query(inverseB);
    assert.deepEqual(await snapshot(),beforeB);
    await verifyA();
    console.log('PASS B: 35 exact signatures, 10 moves, policy OIDs, inverse, exposure + grant guards');

    // Repeat in opposite order to verify that either correction can be recovered alone.
    await db.query(inverseA);
    await db.query(b);
    await verifyB();
    await db.query(a);
    await verifyB();
    await db.query(inverseA);
    await verifyB();
    await db.query(inverseB);
    assert.deepEqual(await snapshot(),pre);
    await db.query(a);
    await db.query(b);
    await verifyA();
    await verifyB();
    console.log('PASS A/B: independent order and recovery across both combinations');
    // Client sessions exercised before and after the OID-preserving relocations.
    const session = n => asJwtSession('authenticated',n);
    const staff = await session(2), trainer = await session(3), foreign = await session(4);
    const unassigned = await session(5), south = await session(6), partner = await session(7);
    const other = await scalar(canonical,foreign);
    const br2 = await scalar(`INSERT INTO branches(gym_id,name) VALUES ('${g}','South') RETURNING id`,owner1);
    const accept = "SELECT accept_staff_invitation_v2(repeat('a',64))";
    await assertDeniedRpc(accept,foreign,'42501','wrong recipient');
    assert.equal((await scalar(accept,staff)).role,'staff');
    const staffId = await scalar(`SELECT id FROM gym_users WHERE user_id='${uid(2)}'`);
    const add = async (n,role,branch) => {
      await q(`INSERT INTO profiles(id,full_name) VALUES ('${uid(n)}','Fixture ${n}')`);
      const id = await scalar(`INSERT INTO gym_users(gym_id,user_id,role,status)
        VALUES ('${g}','${uid(n)}','${role}','active') RETURNING id`);
      if (branch) await q(`INSERT INTO user_branch_access(gym_user_id,branch_id) VALUES ('${id}','${branch}')`);
    };
    await add(3,'trainer',br);
    await add(5,'staff',null);
    await add(6,'manager',br2);
    await add(7,'partner',null);
    const change = (role,branch) => `SELECT update_staff_access_v1('${g}','${staffId}','${role}',ARRAY['${branch}'::uuid])`;
    await assertDeniedRpc(change('manager',br),staff,'42501','self promotion');
    await assertDeniedRpc(change('partner',br),partner,'42501','partner elevation');
    await assertDeniedRpc(change('staff',other.branch_id),owner1,'22023','foreign branch');
    assert.equal(await scalar(change('staff',br),owner1),true);
    assert.equal(await scalar(`SELECT role FROM gym_users WHERE id='${staffId}'`),'staff');
    assert.deepEqual(await q(`SELECT branch_id FROM user_branch_access WHERE gym_user_id='${staffId}'`),[{branch_id:br}]);
    assert.equal(await scalar(`SELECT id FROM profiles WHERE id='${uid(2)}'`,owner1),uid(2));
    assert.deepEqual(await q(`SELECT id FROM profiles WHERE id='${uid(2)}'`,foreign),[]);
    assert.equal(await scalar(`SELECT id FROM gyms WHERE id='${g}'`,staff),g);
    assert.equal(await scalar(`SELECT gymapra_p1_private.is_gym_owner('${g}','${uid(1)}')`,staff),false);
    assert.equal(await scalar(`SELECT gymapra_p1_private.has_branch_access('${br}','${uid(2)}')`,south),false);
    console.log('PASS B: recipient, role hierarchy, owner, profile scope and identity binding');

    const plan = await scalar(`INSERT INTO membership_plans(branch_id,name,duration_days,price)
      VALUES ('${br}','North monthly',30,1000) RETURNING id`,owner1);
    const createOffer = `INSERT INTO offers(gym_id,title,discount_type,discount_value,applicable_branch_ids)
      VALUES ('${g}','North offer','flat',10,ARRAY['${br}'::uuid]) RETURNING id`;
    await assertDeniedRpc(createOffer,staff,'42501','offer creation');
    const offer = await scalar(createOffer,partner);
    assert.equal(await scalar('SELECT id FROM offers',staff),offer);
    assert.deepEqual(await q('SELECT id FROM offers',south),[]);
    const enroll = `SELECT quick_enroll_member_v1('${g}','${br}','Local P2','919300000777',null,
      null,current_date,'${plan}',current_date,0,600,'cash',null,false,'p2-enroll')`;
    const enrolled = await scalar(enroll,staff);
    const {member_id:member,membership_id:contract,payment_id:payment} = enrolled;
    assert.ok(member && contract && payment);
    const summary = `SELECT remaining_due FROM get_member_servicing_summary_v1('${g}','${member}')`;
    const raw = `SELECT id FROM get_member_payments_for_staff_v1('${g}','${member}')`;
    const history = `SELECT id FROM memberships WHERE id='${contract}'`;
    for (const c of [south,trainer,unassigned,foreign]) {
      await assertDeniedRpc(summary,c,'42501','financial summary');
      await assertDeniedRpc(raw,c,'42501','payment projection');
      assert.deepEqual(await q(history,c),[]);
    }
    assert.equal(await scalar(summary,staff),'400.00');
    assert.equal(await scalar(raw,staff),payment);
    assert.equal(await scalar(history,staff),contract);
    assert.equal(await scalar(`SELECT id FROM get_trainer_members_v1('${g}',null)`,trainer),member);
    const follow = `SELECT record_follow_up_activity_v1('${g}','${br}','${member}','initiated','call',
      p_idempotency_key=>'p2-follow')`;
    await assertDeniedRpc(follow,trainer,'42501','trainer follow-up');
    await scalar(follow,staff);
    await scalar(follow,staff);
    assert.equal(await scalar('SELECT count(*)::int FROM follow_up_activities',staff),1);
    assert.deepEqual(await q('SELECT id FROM follow_up_activities',south),[]);
    console.log('PASS B: invoker offer trigger, scoped offers, trainer directory, enrollment and follow-up retry');

    const avatar = `${g}/${member}/${uid(81)}.webp`;
    const asset = `${g}/logos/${uid(82)}.webp`;
    const expense = uid(83);
    const receipt = `${g}/${expense}/${uid(84)}.webp`;
    await db.query(`INSERT INTO storage.objects(bucket_id,name) VALUES
      ('member-avatars','${avatar}'),('gym-assets','${asset}'),('expense-receipts','${receipt}'),
      ('profile-avatars','${uid(1)}/${uid(85)}.webp');
      INSERT INTO expenses(id,gym_id,branch_id,category,amount,created_by)
      VALUES ('${expense}','${g}','${br}','rent',500,'${uid(1)}')`);
    const attach = `SELECT attach_expense_receipt_v1('${g}','${expense}','${receipt}')`;
    await assertDeniedRpc(attach,staff,'42501','staff receipt');
    assert.equal((await scalar(attach,owner1)).success,true);
    await assertDeniedRpc(attach,owner1,'23505','immutable receipt');
    const photo = `SELECT set_member_avatar_v1('${g}','${member}','${avatar}',null)`;
    await assertDeniedRpc(photo,trainer,'42501','trainer write');
    assert.equal((await scalar(photo,staff)).success,true);
    const buckets = async c => (await q('SELECT bucket_id FROM storage.objects ORDER BY bucket_id',c)).map(r=>r.bucket_id);
    assert.deepEqual(await buckets(owner1),['expense-receipts','gym-assets','member-avatars','profile-avatars']);
    assert.deepEqual(await buckets(trainer),['gym-assets','member-avatars']);
    assert.deepEqual(await buckets(south),['gym-assets']);
    assert.deepEqual(await buckets(foreign),[]);
    await q(`UPDATE members SET branch_id='${br2}' WHERE id='${member}'`,owner1);
    assert.deepEqual(await buckets(trainer),['gym-assets']);
    assert.equal(await scalar(history,staff),contract);
    assert.deepEqual(await q(history,south),[]);
    assert.deepEqual(await q(raw,south),[]);
    assert.equal(await scalar(summary,south),'400.00');
    assert.equal(await scalar(`SELECT member_id FROM get_historical_financial_member_refs_v1(
      '${g}',ARRAY['${member}'::uuid])`,staff),member);
    await q(`UPDATE gym_users SET status='suspended' WHERE id='${staffId}'`,owner1);
    assert.deepEqual(await q(history,staff),[]);
    await assertDeniedRpc(raw,staff,'42501','stale staff session');
    assert.equal(await scalar('SELECT count(*)::int FROM payments'),1);
    assert.equal(await scalar('SELECT receipt_url FROM expenses'),receipt);
    console.log('PASS B: Storage references, receipt immutability, P1 projection consumers and revocation');
    await checkGrace();
    // Exercise the same attendance RPC after both optional P2 changes.
    const trial = await scalar(`INSERT INTO membership_plans(branch_id,name,duration_days,price)
      VALUES ('${br2}','Trial',7,0) RETURNING id`);
    const today = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
    let serial = 0;
    const seed = async (status = 'active') => scalar(`INSERT INTO members(gym_id,branch_id,full_name,phone,status)
      VALUES ('${g}','${br2}','Attendance','919100000${++serial}','${status}') RETURNING id`);
    const attachPlan = (id, status, end) => q(`INSERT INTO memberships
      (member_id,gym_id,branch_id,plan_id,status,start_date,end_date,agreed_fee)
      VALUES ('${id}','${g}','${br2}','${trial}','${status}',${today} + (${end} - 6),${today} + (${end}),0)`);
    const tap = (id, reason = null) => `SELECT quick_manual_checkin_v1('${g}','${br2}','${id}',
      ${reason !== null},${reason === null ? 'NULL' : "'" + reason + "'"})`;
    const ledger = id => q(`SELECT verified_by,is_override,override_reason FROM attendance WHERE member_id='${id}'`);
    for (const state of ['inactive','suspended','unassigned','frozen','cancelled','upcoming']) {
      const blocked = await seed(['inactive','suspended'].includes(state) ? state : 'active');
      if (state !== 'unassigned') await attachPlan(blocked,
        ['frozen','cancelled'].includes(state) ? state : 'active', state === 'upcoming' ? 8 : 3);
      for (const actor of [owner1, partner, south]) {
        for (const reason of [null, 'Reception']) {
          const result = await scalar(tap(blocked, reason),actor);
          assert.equal(result.success,false,state);
          assert.equal(result.is_expired,false,state);
          if (state === 'upcoming') assert.equal(result.is_upcoming,true);
        }
      }
      assert.deepEqual(await ledger(blocked),[]);
    }
    const mixed = await seed();
    await attachPlan(mixed,'frozen',12);
    await attachPlan(mixed,'active',0);
    for (const actor of [foreign,staff,trainer,unassigned,anonClient]) {
      await assertDeniedRpc(tap(mixed),actor,'42501','wrong gym, branch, unassigned or anonymous');
    }
    assert.deepEqual(await ledger(mixed),[]);
    const taps = await Promise.all([south,partner,owner1].map(c=>scalar(tap(mixed),c)));
    assert.ok(taps.every(r=>r.success && r.check_in_id && r.check_in_id===taps[0].check_in_id));
    assert.equal(taps.filter(r=>!r.already_checked_in).length,1);
    assert.deepEqual((await ledger(mixed)).map(r=>[r.is_override,r.override_reason]),[[false,null]]);
    console.log('PASS CORE: frozen, absent, inactive, suspended, future, mixed active trial, scope and concurrent duplicate');
    for (const [actor,idx] of [[owner1,1],[partner,7],[south,6]]) {
      const expired = await seed();
      await attachPlan(expired,idx===7?'active':'expired',-1);
      const normal = await scalar(tap(expired),actor);
      assert.equal(normal.success,false);
      assert.equal(normal.is_expired,true);
      for (const bad of ['  ', 'x'.repeat(301)]) assert.equal((await scalar(tap(expired,bad),actor)).success,false);
      for (const c of [staff,trainer,unassigned,foreign]) await assertDeniedRpc(tap(expired,'Reception'),c,'42501','grace scope');
      assert.deepEqual(await ledger(expired),[]);
      const grace = await scalar(tap(expired,'  Reception  '),actor);
      assert.equal(grace.success,true);
      assert.equal((await scalar(tap(expired,'Retry'),owner1)).check_in_id,grace.check_in_id);
      assert.deepEqual(await ledger(expired),[{verified_by:uid(idx),is_override:true,override_reason:'Reception'}]);
    }
    // Same-branch staff and trainer may check in eligible members but may not grant grace.
    await add(8,'staff',br2);
    await add(9,'trainer',br2);
    for (const c of [await session(8),await session(9)]) {
      const denied = await seed();
      await attachPlan(denied,'expired',-1);
      const blocked = await scalar(tap(denied,'Reception'),c);
      assert.deepEqual(await ledger(denied),[]);
      await attachPlan(denied,'active',5);
      assert.equal((await scalar(tap(denied),c)).success,true);
      assert.equal(blocked.success,false);
      assert.equal(blocked.needs_manager_override,true);
    }
    console.log('PASS CORE: expiry, authorized grace, reason, actor, retry, staff/trainer denial');
  } finally {
    await Promise.allSettled(allClients.map(c => c.end()));
    if (started) invoke('pg_ctl', ['-D', cluster, '-w', '-t', '12', '-m', 'fast', 'stop']);
    if (!fs.existsSync(path.join(cluster,'postmaster.pid'))) fs.rmSync(cluster, { recursive: true, force: true });
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
