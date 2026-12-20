// Windows-only ephemeral cluster. Never consumes a connection string or existing data directory.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const toolsDir = process.env.FINAL_B_PG_TOOLS;
if (!toolsDir || !path.isAbsolute(toolsDir))
    throw Error("Supply FINAL_B_PG_TOOLS with disposable local PostgreSQL binaries and pg.");
const { Client } = require(path.join(toolsDir, "node_modules/pg"));
const cluster = fs.mkdtempSync(path.join(toolsDir, "isolated-"));
const { randomBytes, randomInt } = require("node:crypto");
const password = randomBytes(32).toString("hex"), port = randomInt(25200, 35200);
const bin = path.join(toolsDir, "node_modules/@embedded-postgres/windows-x64/native/bin/");
function invoke(exe, args) {
    const out = spawnSync(bin + exe + ".exe", args, { env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: process.env.TEMP, TMP: process.env.TMP }, encoding: "utf8", timeout: 40000, windowsHide: true, stdio: exe === "pg_ctl" ? "ignore" : "pipe" });
    if (out.status !== 0)
        throw Error((out.error?.message || "") + " " + out.status + " " + out.stderr?.slice(-550) + " " + out.stdout?.slice(-300));
}
const all = [];
async function connect() {
    const c = new Client({ host: "127.0.0.1", port, user: "local_test", database: "postgres", password, ssl: false, statement_timeout: 15000, connectionTimeoutMillis: 3000 });
    await c.connect();
    all.push(c);
    return c;
}
(async () => {
    const pf = cluster + ".pw";
    fs.writeFileSync(pf, password + "\n", { flag: "wx", mode: 0o600 });
    try {
        invoke("initdb", ["-D", cluster, "-U", "local_test", "--pwfile=" + pf, "-A", "scram-sha-256", "--no-locale", "-E", "UTF8", "-N"]);
    }
    finally {
        fs.unlinkSync(pf);
    }
    invoke("pg_ctl", ["-D", cluster, "-l", cluster + "/server.log", "-o", "-h 127.0.0.1 -p " + port + " -F", "-w", "-t", "12", "start"]);
    try {
        const db = await connect();
        console.log((await db.query("show server_version")).rows);
        const assert = require("node:assert/strict"), read = fs.readFileSync;
        const uid = i => '10000000-0000-4000-8000-' + String(i).padStart(12, '0');
        const q = async (text, c = db) => (await c.query(text)).rows;
        const scalar = async (text, c = db) => Object.values((await q(text, c))[0])[0];
        const outcome = p => p.then(() => "OK", err => err.code + ":" + err.message);
        const test = async (op, expected) => assert.equal(await outcome(op), expected);
        const master = read("supabase/master_schema.sql", "utf8");
        const base = read('supabase/proposals/20261216000008_sec03_04_unified_atomic_rollout.sql', 'utf8');
        const r1 = read('supabase/proposals/20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql', 'utf8');
        const fn = (name, s = base) => { const a = s.indexOf("CREATE OR REPLACE FUNCTION public." + name + "("); assert.ok(a >= 0); return s.slice(a, s.indexOf("$$;", a) + 3); };
        await db.query(`create role anon;create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;
grant usage on schema auth to authenticated;
insert into auth.users values ('${uid(1)}','a@example.com',now(),'{}'),('${uid(2)}','b@example.com',now(),'{}'),('${uid(3)}','c@example.com',now(),'{}');

${master.slice(master.indexOf("CREATE TABLE IF NOT EXISTS public.accounts"), master.indexOf("CREATE TABLE IF NOT EXISTS public.notices"))}
alter table members add column gym_id uuid,add column imported_at timestamptz,add column migration_row_id uuid,
 add column joining_date date,add column gender text,add column date_of_birth date,add column address text,
 add column emergency_contact_name text,add column emergency_contact_phone text;
${base.slice(base.indexOf("CREATE OR REPLACE FUNCTION public._get_gym_owner_id"), base.indexOf("DROP TRIGGER IF EXISTS trg_sec03_memberships_integrity"))}
${fn("create_owner_account")}
${fn("create_owner_account_v2")}
${fn("verify_invitation_token")}
${fn("verify_invitation_token_v2")}
${fn("accept_invitation", r1)}
${fn("accept_staff_invitation_v2", r1)}
${r1.slice(r1.indexOf("CREATE OR REPLACE FUNCTION public.quick_import_members_v1"), r1.indexOf("$function$;", r1.indexOf("CREATE OR REPLACE FUNCTION public.quick_import_members_v1")) + 11)}
alter table accounts enable row level security;
alter table gym_users enable row level security;
alter table user_branch_access enable row level security;
alter table invitations enable row level security;
alter table gyms enable row level security;
alter table branches enable row level security;
alter table members enable row level security;
alter table membership_plans enable row level security;
${base.split(/\r?\n/).filter(line => /^(REVOKE ALL|GRANT EXECUTE) ON FUNCTION public[.](is_gym_owner|is_gym_owner_or_partner|is_gym_staff|has_branch_access|has_branch_read_access|can_manage_gym_user|is_member_owner|has_gym_role|create_owner_account|create_owner_account_v2|_enforce_identity_immutability|_enforce_operational_integrity|_get_gym_owner_id)\(/.test(line)).join("\n")}
${r1.split(/\r?\n/).filter(line => /^(REVOKE ALL|GRANT EXECUTE) ON FUNCTION public[.](quick_import_members_v1|accept_invitation|accept_staff_invitation_v2)\(/.test(line)).join("\n")}
${base.slice(base.indexOf("-- 4.1 accounts"), base.indexOf("-- 4.4 profiles"))}
${base.slice(base.indexOf("-- 4.5 invitations"), base.indexOf("-- 4.8 memberships"))}
set test.uid='${uid(1)}';`);
        await db.query(read("supabase/proposals/final-a/20261218000001_sec06_persistence.sql", "utf8"));
        const migration = read('supabase/proposals/final-b/20261218000003_final_b.sql', 'utf8');
        const verify = read('supabase/proposals/final-b/20261218000004_final_b_verify_readonly.sql', 'utf8');
        await db.query("create role inherited_role;grant inherited_role to authenticated;grant update(branch_id) on user_branch_access to inherited_role");
        await test(db.query(migration), "42501:Unsafe effective FINAL-B privileges for authenticated");
        await db.query("rollback; revoke update(branch_id) on user_branch_access from inherited_role;drop role inherited_role");
        assert.equal(await scalar("select to_regclass('public.account_limits') is null"), true);
        const locker = await connect();
        await locker.query("begin; lock table public.accounts in access share mode");
        await assert.rejects(db.query(migration), { code: '55P03' });
        await db.query("rollback");
        await locker.query("rollback");
        assert.match(migration, /SET LOCAL statement_timeout = '60s'/);
        await db.query("grant update(owner_id) on accounts to public");
        await db.query(migration);
        assert.equal(await scalar("select has_column_privilege('public','accounts','owner_id','update')"), false);
        const results = await db.query(verify);
        assert.deepEqual(results.map(r => r.rows.length), [0, 14, 4, 0, 1, 6, 2, 3, 0]);
        for (const r of [1, 2, 4])
            for (const row of results[r].rows)
                for (const [key, v] of Object.entries(row))
                    if (!['signature', 'relname'].includes(key))
                        assert.equal(v, true, key + " " + row.signature);
        for (const row of results[5].rows)
            assert.ok(['O', 'A'].includes(row.tgenabled));
        for (const row of results[6].rows)
            assert.equal(row.permissive, "RESTRICTIVE");
        for (const row of results[7].rows)
            assert.deepEqual([row.members, row.staff, row.branches], [null, null, null]);
        console.log('PASS migration, timeout rollback, inherited grant rejection and PUBLIC revocation, read-only checks, unset defaults');
        const asUser = async (i) => { const c = await connect(); await c.query(`set role authenticated;set test.uid='${uid(i)}';set statement_timeout='7s'`); return c; };
        const owner = await asUser(1);
        const { gym_id: g, account_id: a, branch_id: b } = await scalar("select onboard_workspace_v1('Owner','Gym','1234567890','Central',null)", owner);
        const partner = await asUser(2), staff = await asUser(3);
        async function add(i, role, status = "active", gym = g) {
            await db.query(`insert into profiles(id,full_name) values ('${uid(i)}','User${i}') on conflict do nothing`);
            return scalar(`insert into gym_users(gym_id,user_id,role,status) values('${gym}','${uid(i)}','${role}','${status}') returning id`);
        }
        const p = await add(2, "partner"), s = await add(3, "staff");
        const token = n => String(n).padStart(64, '0');
        const invite = (n, email, by = owner) => q(`insert into invitations(gym_id,email,type,role,branch_ids,token_hash,invited_by)
 values('${g}','${email}','staff','staff',array['${b}'::uuid],'${token(n)}',auth.uid())`, by);
        const accept = (n, c = staff) => q(`select accept_staff_invitation_v2('${token(n)}')`, c);
        async function blocked(c) {
            const end = Date.now() + 3000;
            while (Date.now() < end)
                if (await scalar("select cardinality(pg_blocking_pids(" + c.processID + "))>0"))
                    return;
            throw Error("expected a blocked transaction");
        }
        const control = await connect();
        const denyStaff = "42501:Staff change denied", invalid = "P0001:Invalid or expired invitation";
        const edit = (c, target, role, branch = b) => q(`select update_staff_access_v1('${g}','${target}','${role}',array['${branch}'::uuid])`, c);
        const byId = id => scalar(`select role from gym_users where id='${id}'`);
        await db.query("insert into auth.users select ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid, 'test'||i||'@example.com',now(),'{}' from generate_series(4,10) i");
        const other = await asUser(4), manager = await asUser(5), suspended = await asUser(6);
        const foreign = await scalar("select onboard_workspace_v1('Other','Elsewhere','1234567890','Central',null)", other);
        const root = await scalar(`select id from gym_users where gym_id='${g}' and role='owner'`);
        await add(5, 'manager');
        await add(6, 'partner', 'suspended');
        const scopeSnapshot = () => q(`select gu.id,gu.role,gu.status,uba.branch_id from gym_users gu left join user_branch_access uba on uba.gym_user_id=gu.id order by gu.id,uba.branch_id`);
        const foreignTarget = await add(7, "staff", "active", foreign.gym_id);
        const beforeDenied = await scopeSnapshot();
        await test(edit(owner, root, 'partner'), denyStaff);
        await test(edit(owner, s, 'owner'), denyStaff);
        await test(edit(partner, s, 'partner'), denyStaff);
        await test(edit(partner, p, 'staff'), denyStaff);
        await test(edit(manager, s, 'trainer'), denyStaff);
        await test(edit(suspended, s, 'manager'), denyStaff);
        await test(edit(other, s, 'manager'), denyStaff);
        await test(edit(owner, foreignTarget, 'manager'), denyStaff);
        await test(edit(owner, s, 'staff', foreign.branch_id), '22023:Invalid branch assignment');
        await assert.rejects(q(`update gym_users set role='partner' where id='${s}'`, owner), { code: '42501' });
        await assert.rejects(q(`delete from user_branch_access where gym_user_id='${s}'`, owner), { code: '42501' });
        assert.deepEqual(await scopeSnapshot(), beforeDenied);
        assert.equal(await byId(s), 'staff');
        await edit(partner, s, 'manager');
        assert.equal(await byId(s), 'manager');
        assert.equal(await scalar(`select branch_id from user_branch_access where gym_user_id='${s}'`), b);
        await edit(owner, s, 'staff');
        console.log('PASS owner, self, partner, suspended, unassigned, foreign role and branch checks');
        // Force a waiter with pg_blocking_pids instead of relying on a timer or request order.
        async function race(first, lock, second, finish) {
            await first.query('begin');
            try {
                await first.query(lock);
                const waiting = outcome(second());
                await blocked(waitingClient);
                if (finish)
                    await first.query(finish);
                await first.query('commit');
                return await waiting;
            }
            catch (e) {
                await first.query('rollback');
                throw e;
            }
        }
        let waitingClient = partner;
        await db.query("create policy narrow on invitations as restrictive for select to authenticated using (invited_by=auth.uid())");
        const duplicate = await race(owner, `insert into invitations(gym_id,email,type,role,branch_ids,token_hash,invited_by)
 values('${g}','hidden@example.org','staff','staff',array['${b}'::uuid],'${token(1)}',auth.uid())`, () => invite(2, 'HIDDEN@example.org', partner));
        assert.equal(duplicate, '23505:Pending invitation already exists');
        assert.equal(await scalar("select count(*)::int from invitations", partner), 0);
        assert.equal(await scalar("select count(*)::int from invitations"), 1);
        await db.query("drop policy narrow on invitations");
        console.log("PASS owner versus partner duplicate while SELECT hides owner invitation");
        const lockUser = id => `select id from gym_users where id='${id}' for update`;
        const suspend = id => `update gym_users set status='suspended' where id='${id}'`;
        const state = n => scalar(`select status from invitations where token_hash='${token(n)}'`);
        waitingClient = staff;
        for (const [n, change] of [[3, suspend(s)], [4, `delete from gym_users where id='${s}'`]]) {
            await invite(n, 'c@example.com');
            assert.equal(await race(control, lockUser(s), () => accept(n), change), invalid);
            assert.equal(await state(n), 'revoked');
            await test(accept(n), invalid);
            if (n === 3)
                await db.query(`update gym_users set status='active' where id='${s}'`);
        }
        assert.equal(await scalar(`select count(*)::int from gym_users where id='${s}'`), 0);
        await invite(5, 'c@example.com', partner);
        assert.equal(await race(control, lockUser(p), () => accept(5), suspend(p)), invalid);
        await db.query(`update gym_users set status='active' where id='${p}'`);
        await test(accept(5), invalid);
        // A direct revoke must win against a waiting acceptance just like removal.
        await invite(12, 'c@example.com');
        const revokeId = await scalar(`select id from invitations where token_hash='${token(12)}'`);
        assert.equal(await race(owner, `update invitations set status='revoked' where id='${revokeId}'`, () => accept(12)), invalid);
        assert.equal(await state(12), 'revoked');
        await invite(6, 'c@example.com');
        const rid = await scalar(`select id from invitations where token_hash='${token(6)}'`);
        await test(db.query(`update invitations set token_hash='${token(93)}' where id='${rid}'`), '42501:Invitation tenant, inviter, type, role, and token_hash are immutable');
        const replace = (n, c) => scalar(`select rotate_staff_invitation_v1('${g}','${rid}','${token(n)}')`, c);
        await assert.rejects(replace(1, owner), { code: "23505" });
        assert.equal(await state(6), "pending");
        await test(replace(11, manager), "42501:Invitation unavailable");
        await test(replace(11, suspended), "42501:Invitation unavailable");
        await test(replace(11, other), "42501:Invitation unavailable");
        await db.query(`update branches set is_active=false where id='${b}'`);
        await test(replace(11, owner), "22023:Invalid invitation scope");
        assert.equal(await state(6), "pending");
        await db.query(`update branches set is_active=true where id='${b}'`);
        assert.equal(await race(owner, `select rotate_staff_invitation_v1('${g}','${rid}','${token(7)}')`, () => accept(6)), invalid);
        await test(accept(6), invalid);
        assert.equal(await state(6), 'revoked');
        assert.equal((await scalar(`select verify_invitation_token_v2('${token(6)}')`, staff)).valid, false);
        assert.equal((await scalar(`select verify_invitation_token_v2('${token(7)}')`, staff)).valid, true);
        assert.equal(await state(7), 'pending');
        const newId = await scalar(`select id from invitations where token_hash='${token(7)}'`);
        assert.notEqual(rid, newId);
        const rotateAgain = (n, c) => scalar(`select rotate_staff_invitation_v1('${g}','${newId}','${token(n)}')`, c);
        await owner.query('begin');
        const replacement = await rotateAgain(9, owner);
        const loser = outcome(rotateAgain(10, partner));
        await blocked(partner);
        await owner.query('commit');
        assert.equal(await loser, "42501:Invitation unavailable");
        assert.equal(replacement.replaced_id, newId);
        assert.equal(await state(7), 'revoked');
        await test(accept(7), invalid);
        assert.equal(await scalar("select count(*)::int from invitations where email='c@example.com' and status='pending'"), 1);
        await test(accept(9, other), '42501:Invitation email does not match authenticated user');
        await test(q(`select accept_invitation('${token(7)}')`, staff), invalid);
        console.log("PASS immutable SEC-03 trigger, rollback, competing replacements and both entry points");
        console.log('PASS concurrent suspension, removal, inviter revocation, rotation and stale replay');
        await db.query(`insert into account_limits(account_id,members,staff) values('${a}',1,3)`);
        const rival = await asUser(8);
        await invite(8, 'test8@example.com');
        waitingClient = rival;
        assert.equal(await race(staff, `select accept_invitation('${token(9)}')`, () => accept(8, rival)), '23514:Account limit reached for staff');
        assert.equal(await state(8), 'pending');
        assert.equal(await state(9), 'accepted');
        assert.equal(await scalar(`select branch_id from user_branch_access join gym_users on gym_user_id=gym_users.id where user_id='${uid(3)}'`), b);
        assert.equal(await scalar(`select count(*)::int from gym_users where gym_id='${g}' and user_id='${uid(8)}'`), 0);
        await test(accept(9), invalid);
        const staffAtCapacity = await scopeSnapshot();
        await test(edit(manager, p, 'staff'), denyStaff);
        assert.deepEqual(await scopeSnapshot(), staffAtCapacity);
        const g2 = await scalar(`insert into gyms(account_id,name) values('${a}','Other') returning id`);
        const b2 = await scalar(`insert into branches(gym_id,name) values('${g2}','West') returning id`);
        const member = (gym, branch, i) => `insert into members(gym_id,branch_id,full_name,phone) values('${gym}','${branch}','Test','912345678${i}')`;
        waitingClient = await asUser(1);
        const atCap = '23514:Account limit reached for members';
        assert.equal(await race(owner, member(g, b, 1), () => waitingClient.query(member(g2, b2, 2))), atCap);
        assert.equal(await scalar('select count(*)::int from members'), 1);
        await db.query('update account_limits set branches=3');
        const branchInsert = gym => `insert into branches(gym_id,name) values('${gym}','One remaining')`;
        assert.equal(await race(owner, branchInsert(g), () => waitingClient.query(branchInsert(g2))), '23514:Account limit reached for branches');
        assert.equal(await scalar(`select count(*)::int from branches where gym_id in ('${g}','${g2}')`), 3);
        await waitingClient.query('begin isolation level repeatable read');
        await test(waitingClient.query(member(g, b, 3)), '25000:Fresh snapshots require READ COMMITTED');
        await waitingClient.query('rollback');
        await owner.query(`insert into membership_plans(branch_id,name,duration_days,price) values('${b}','Test',30,1000)`);
        await db.query('update account_limits set members=2');
        const batch = [4, 5].map(i => ({ row_id: uid(i), full_name: 'Import ' + i, phone: '987654321' + i }));
        const bulk = () => scalar(`select quick_import_members_v1('${g}','${b}','${JSON.stringify(batch)}')`, owner);
        const first = await bulk();
        assert.deepEqual(first.map(row => row.status), ['imported', 'failed']);
        assert.equal(first[1].code, '23514');
        const retry = await bulk();
        assert.deepEqual(retry.map(row => row.status), ['already_imported', 'failed']);
        assert.equal(retry[0].member_id, first[0].member_id);
        await db.query("update account_limits set members=1;update members set notes='retained'");
        await test(db.query(member(g2, b2, 6)), atCap);
        assert.equal(await scalar("select count(*)::int from members where notes='retained'"), 2);
        console.log('PASS concurrent staff, cross-gym member race, isolation guard, bulk import, retry at capacity and grandfathered rows');
        // Assert SQLSTATEs and check the persisted account after denial.
        const onboardSql = "select onboard_workspace_v1('Owner','Gym','1234567890','Central',null)";
        const trial = await scalar(`select trial_ends_at=created_at+interval '14 days' from accounts where id='${a}'`);
        assert.equal(trial, true);
        const startTerm = await scalar(`select workspace_entitlements_v1('${g}')`, owner);
        await assert.rejects(q(`update accounts set subscription_tier='pro' where id='${a}'`, owner), { code: '42501' });
        const accountTerms = () => scalar(`select workspace_entitlements_v1('${g}')`, owner);
        assert.equal((await accountTerms()).tier, startTerm.tier);
        const redeem = `select redeem_pilot_code_v1('${g}',repeat('A',64))`;
        await db.query(`insert into pilot_grants(code_hash,recipient_id,valid_until,duration_days) values(encode(sha256(convert_to(repeat('A',64),'UTF8')),'hex'),'${uid(1)}',now()+interval '1 day',60)`);
        await assert.rejects(q(redeem, partner), { code: '42501' });
        await assert.rejects(q('select code_hash from pilot_grants', owner), { code: '42501' });
        waitingClient = await asUser(1);
        assert.equal(await race(owner, redeem, () => waitingClient.query(redeem)), "22023:Pilot already redeemed");
        assert.equal((await accountTerms()).kind, 'pilot');
        const service = await connect();
        await service.query("set role service_role");
        const manage = `select manage_subscription_v1('${a}','${uid(50)}','activate','pro','2035-01-01','${uid(1)}')`;
        await assert.rejects(q(manage, owner), { code: '42501' });
        await assert.rejects(q(manage, partner), { code: '42501' });
        await q(manage, service);
        await q(manage, service);
        await assert.rejects(q(manage.replace("2035", "2036"), service), { code: "22023" });
        await q(manage.replace(uid(50), uid(51)).replace("activate", "extend").replace("2035", "2036"), service);
        assert.equal(await scalar("select count(*)::int from subscription_events"), 3);
        assert.equal((await accountTerms()).kind, 'paid');
        console.log('PASS subscription isolation, pilot contention, privileged activation, retry and extension');
        const fresh = await asUser(10);
        await assert.rejects(q(onboardSql.replace('null', "repeat('B',64)"), fresh), { code: '22023' });
        assert.equal(await scalar(`select count(*)::int from accounts where owner_id='${uid(10)}'`), 0);
        assert.equal(await scalar(`select count(*)::int from profiles where id='${uid(10)}'`), 0);
        const another = await asUser(10);
        const duplicateOwners = await Promise.all([scalar(onboardSql, fresh), scalar(onboardSql, another)]);
        assert.deepEqual(duplicateOwners[0], duplicateOwners[1]);
        assert.equal(await scalar(`select count(*)::int from accounts where owner_id='${uid(10)}'`), 1);
        assert.deepEqual(await scalar(onboardSql, fresh), duplicateOwners[0]);
        const provisioned = await q(`select a.id account_id, g.id gym_id, b.id branch_id,
            a.subscription_tier, a.trial_ends_at=a.created_at+interval '14 days' as trial,
            b.name, gu.role, gu.status
          from accounts a join gyms g on g.account_id=a.id join branches b on b.gym_id=g.id
          join gym_users gu on gu.gym_id=g.id join profiles p on p.id=gu.user_id
          where a.owner_id='${uid(10)}' and p.id=a.owner_id`);
        assert.deepEqual(provisioned, [{...duplicateOwners[0], subscription_tier:'starter',
          trial:true, name:'Central', role:'owner', status:'active'}]);
        const acceptedUser = await scalar(`select id from gym_users where gym_id='${g}' and user_id='${uid(3)}'`);
        assert.deepEqual(await q(`update gym_users set status='suspended' where id='${acceptedUser}' returning status`, owner), [{ status: 'suspended' }]);
        assert.deepEqual(await q(`select id from branches where gym_id='${g}'`, staff), []);
        assert.deepEqual(await q(`delete from gym_users where id='${acceptedUser}' returning id`, owner), [{ id: acceptedUser }]);
        await db.query(`delete from gyms where account_id='${a}';delete from accounts where id='${a}'`);
        for (const table of ['account_limits', 'pilot_grants', 'subscription_events'])
            assert.equal(await scalar('select count(*)::int from ' + table), 0);
        console.log('PASS concurrent provisioning, failed onboarding rollback and account cascades');
    }
    finally {
        await Promise.allSettled(all.map(c => c.end()));
        invoke("pg_ctl", ["-D", cluster, "-w", "-t", "12", "-m", "fast", "stop"]);
    }
})().catch(e => { console.log(e.message, e.code, e.where, e.stack?.split("\n").slice(1, 4)); process.exitCode = 1; });
