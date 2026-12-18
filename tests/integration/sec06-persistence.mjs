// Called only after the SEC-05 staging gates. All writes use authenticated fixture sessions.
import assert from "node:assert/strict";

async function ok(query) {
  const {data,error} = await query;
  assert.ifError(error);
  assert.ok(data);
  return data;
}

export async function verifyFinalA({admin, owner, partner, managerA, staffA, suspended,
  crossOwner, gymId, branchA, branchB, memberId, runTag}) {
  console.log("[FINAL-A] Checking offer scope, grace check-in, lifecycle and activity retries");
  const db = owner.directClient;
  const scope = {p_gym_id:gymId,p_branch_id:branchA,p_member_id:memberId};
  const override = {...scope,p_is_override:true,p_override_reason:"Manager approved grace"};
  const checkin = (actor,args) => ok(actor.directClient.rpc("quick_manual_checkin_v1",args));
  const forbidden = await checkin(staffA,override);
  assert.equal(forbidden.success,false);
  assert.equal(forbidden.needs_manager_override,true);
  const blank = await checkin(owner,{...override,p_override_reason:" "});
  assert.equal(blank.success,false);
  assert.match(blank.error,/reason/i);
  assert.deepEqual(await ok(admin.from("attendance").select("id").eq("member_id",memberId)),[]);
  const first = await checkin(managerA,override);
  assert.equal(first.success,true);
  assert.equal(first.already_checked_in,false);
  const retry = await checkin(owner,{...override,p_override_reason:"Second attempt"});
  assert.equal(retry.already_checked_in,true);
  assert.equal(retry.check_in_id,first.check_in_id);
  assert.deepEqual(await ok(admin.from("attendance").select("is_override,override_reason,verified_by")
    .eq("member_id",memberId)),[{is_override:true,override_reason:override.p_override_reason,verified_by:managerA.userId}]);

  const plan = await ok(db.from("membership_plans").insert({
    branch_id:branchA,name:runTag,duration_days:30,price:1000
  }).select("id").single());
  const today = new Date(Date.now()+19800000).toISOString().slice(0,10);
  const assigned = await ok(db.rpc("assign_membership_v1",{...scope,p_plan_id:plan.id,
    p_start_date:today,p_amount_paid:0,p_idempotency_key:runTag+"-assignment"}));
  assert.equal(assigned.success,true);
  const contract = () => ok(admin.from("memberships").select("id,agreed_fee,status,cancellation_reason")
    .eq("member_id",memberId).single());
  const before = await contract();
  assert.equal(Number(before.agreed_fee),1000);

  const offer = {gym_id:gymId,title:runTag,discount_type:"percentage",discount_value:10,
    applicable_branch_ids:[branchA],applicable_plan_ids:[plan.id],valid_until:today};
  for (const actor of [staffA,managerA,suspended,crossOwner]) {
    const denied = await actor.directClient.from("offers").insert(offer);
    assert.equal(denied.error?.code,"42501");
  }
  const mismatch = await db.from("offers").insert({...offer,applicable_branch_ids:[branchB]});
  assert.equal(mismatch.error?.code,"22023");
  const rows = () => ok(admin.from("offers").select("*").eq("gym_id",gymId));
  assert.deepEqual(await rows(),[]);
  const created = await ok(db.from("offers").insert(offer).select("id").single());
  const visible = actor => ok(actor.directClient.from("offers").select("id").eq("id",created.id));
  assert.deepEqual(await visible(staffA),[created]);
  for (const actor of [crossOwner,suspended]) assert.deepEqual(await visible(actor),[]);
  const edit = fields => ok(partner.directClient.from("offers").update(fields).eq("id",created.id).select("id").single());
  await edit({discount_value:20,is_active:false});
  assert.deepEqual(await visible(staffA),[]);
  const [stored] = await rows();
  assert.equal(Number(stored.discount_value),20);
  assert.equal(stored.created_by,owner.userId);
  assert.equal(stored.updated_by,partner.userId);
  await edit({is_active:true,valid_until:"2000-01-01"});
  assert.deepEqual(await visible(staffA),[]);
  await edit({valid_until:null,applicable_branch_ids:[branchB],applicable_plan_ids:[]});
  assert.deepEqual(await visible(managerA),[]);
  await edit({applicable_branch_ids:[branchA]});
  assert.deepEqual(await visible(managerA),[created]);
  await edit({removed:true});
  assert.equal((await rows())[0].is_active,false);
  assert.deepEqual(await contract(),before);

  for (const channel of ["call","whatsapp"]) {
    const log = {...scope,p_event_type:"initiated",p_channel:channel,p_outcome:"Initiated",
      p_idempotency_key:runTag+"-"+channel};
    const record = () => ok(staffA.directClient.rpc("record_follow_up_activity_v1",log));
    const saved = await record();
    assert.ok(saved.activity_id);
    assert.equal((await record()).activity_id,saved.activity_id);
  }
  assert.equal((await ok(admin.from("follow_up_activities").select("id").eq("member_id",memberId))).length,2);
  const states = await ok(admin.from("follow_up_states").select("member_id").eq("member_id",memberId));
  assert.deepEqual(states,[{member_id:memberId}]);
  const script = await ok(managerA.directClient.from("follow_up_scripts").insert({
    gym_id:gymId,title:runTag,category:"general",template:"Test follow-up",
    created_by:managerA.userId,updated_by:managerA.userId,is_active:true
  }).select("id").single());
  await ok(db.from("follow_up_scripts").update({is_active:false,updated_by:owner.userId})
    .eq("id",script.id).select("id").single());
  const archived = await ok(admin.from("follow_up_scripts").select("is_active").eq("id",script.id).single());
  assert.equal(archived.is_active,false);
  const notice = {gym_id:gymId,branch_id:branchB,title:runTag,content:"Fixture only",priority:"normal",
    created_by:managerA.userId,is_active:true,published_at:new Date().toISOString()};
  const deniedNotice = await managerA.directClient.from("notices").insert(notice);
  assert.equal(deniedNotice.error?.code,"42501");
  await ok(managerA.directClient.from("notices").insert({...notice,branch_id:branchA}).select("id").single());
  const notices = await ok(admin.from("notices").select("branch_id").eq("gym_id",gymId));
  assert.deepEqual(notices,[{branch_id:branchA}]);
  const cancellation = {p_gym_id:gymId,p_membership_id:before.id,p_action:"cancel",p_reason:"Relocation"};
  const denied = await staffA.directClient.rpc("manage_membership_v1",cancellation);
  assert.equal(denied.error?.code,"42501");
  assert.deepEqual(await contract(),before);
  assert.equal((await ok(db.rpc("manage_membership_v1",cancellation))).success,true);
  assert.deepEqual(await contract(),{...before,status:"cancelled",cancellation_reason:"Relocation"});

}
