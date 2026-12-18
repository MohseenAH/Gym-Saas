import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { hasCapability } from "@/lib/auth/capabilities";
import { isNoticeExpired } from "@/lib/validations/notices";
import { saveOfferAction } from "@/lib/actions/offers";
import { staffCheckInAction } from "@/lib/actions/attendance";
import { redeemPilotCodeAction } from "@/lib/actions/gym";

const gymId = "11111111-1111-4111-8111-111111111111";
const branch = "22222222-2222-4222-8222-222222222222";
const id = "33333333-3333-4333-8333-333333333333";
const offer = { gymId, title:"Summer", discountType:"percentage", discountValue:20, applicableBranchIds:[branch] };
const mocks = vi.hoisted(() => ({
  auth:vi.fn(), from:vi.fn(), insert:vi.fn(), update:vi.fn(), eq:vi.fn(), rpc:vi.fn(), single:vi.fn()
}));
vi.mock("@/lib/auth/guard",()=>({getAuthorizedActionContext:mocks.auth}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>mocks,getCachedUser:async()=>({id:"actor"})}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));

beforeEach(()=>{
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({role:"owner",gymId,branchIds:[branch]});
  const query = {eq:mocks.eq,select:()=>({single:mocks.single})};
  mocks.eq.mockReturnValue(query);
  mocks.insert.mockReturnValue(query);
  mocks.update.mockReturnValue(query);
  mocks.from.mockReturnValue(mocks);
  mocks.single.mockResolvedValue({data:{id},error:null});
  mocks.rpc.mockResolvedValue({data:{success:true},error:null});
});

describe("SEC-06 persistence",()=>{
  it.each(["trainer","staff","manager"])("rejects %s promotion mutations",async role=>{
    mocks.auth.mockResolvedValue({role,gymId,branchIds:[branch]});
    expect((await saveOfferAction("create",offer)).success).toBe(false);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("checks scope and discount before writing",async()=>{
    for(const input of [{...offer,applicableBranchIds:[id]}, {...offer,discountValue:101},
      {...offer,validFrom:"2026-02-30"}, {...offer,validUntil:"2000-01-01"}]){
      expect((await saveOfferAction("create",input)).success).toBe(false);
    }
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("persists eligibility without touching contracts or accepting actor fields",async()=>{
    expect((await saveOfferAction("create",{...offer,created_by:id,applicablePlanIds:[id]})).success).toBe(true);
    expect(mocks.from.mock.calls).toEqual([["offers"]]);
    expect(mocks.insert.mock.calls[0][0]).toMatchObject({gym_id:gymId,applicable_plan_ids:[id],applicable_branch_ids:[branch]});
    expect(mocks.insert.mock.calls[0][0]).not.toHaveProperty("created_by");
  });
  it("requires a persisted row on edit, activation and soft removal",async()=>{
    mocks.single.mockResolvedValue({data:null,error:null});
    for (const op of ["edit","toggle","remove"] as const) {
      expect((await saveOfferAction(op,{...offer,id,isActive:false})).success).toBe(false);
    }
    expect(mocks.eq).toHaveBeenCalledWith("gym_id",gymId);
    expect(mocks.eq).toHaveBeenCalledWith("id",id);
    expect(mocks.update).toHaveBeenLastCalledWith({removed:true});
  });
  it("passes a trimmed reason only on an override",async()=>{
    for (const isOverride of [true,false]) {
      await staffCheckInAction({gymId,branchId:branch,memberId:id,isOverride,overrideReason:"  grace  "});
      expect(mocks.rpc).toHaveBeenLastCalledWith("quick_manual_checkin_v1",
        expect.objectContaining({p_override_reason:isOverride?"grace":null,p_is_override:isOverride}));
    }
  });
  it("matches the notice policy and exclusive expiry",()=>{
    expect(hasCapability("staff","notices:manage")).toBe(false);
    expect(hasCapability("manager","notices:manage")).toBe(true);
    expect(isNoticeExpired("2026-01-01T00:00:00Z",Date.UTC(2026,0,1))).toBe(true);
  });
  it("redeems pilot codes through redeem_pilot_code_v1 RPC without direct accounts table writes", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { success: true, trial_ends_at: "2027-02-15T00:00:00.000Z" },
      error: null,
    });
    const res = await redeemPilotCodeAction({ gymId, code: " " + "ab".repeat(32) + " " });
    expect(res.success).toBe(true);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("redeem_pilot_code_v1", {
      p_gym_id: gymId,
      p_code: "AB".repeat(32),
    });

    const invalid = await redeemPilotCodeAction({ gymId, code: "BADCODE" });
    expect(invalid.success).toBe(false);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect((await redeemPilotCodeAction({ gymId, code: "BC".repeat(32) })).success).toBe(false);
  });

  it("combines portal dashboard notice expiry & branch filters and selects attendance override reason", () => {
    const portalDashboard = readFileSync("app/portal/[gymId]/dashboard/page.tsx", "utf8");
    expect(portalDashboard).toContain("and(or(expires_at.is.null");
    expect(portalDashboard.match(/\.or\(/g)?.length).toBe(1);

    const attendancePage = readFileSync("app/app/[gymId]/attendance/page.tsx", "utf8");
    expect(attendancePage).toContain("is_override, override_reason");
    expect(attendancePage).toContain("overrideReason");
  });
});

it("keeps the isolated FINAL-A proposal and staging entry point outside subscription work", () => {
  const scoped = "supabase/proposals/final-a/";
  const sql = readFileSync(scoped + "20261218000001_sec06_persistence.sql", "utf8");
  const verification = readFileSync(scoped + "20261218000002_sec06_verify_readonly.sql", "utf8");
  expect(sql).toContain("ON CONFLICT (member_id, check_in_date) DO NOTHING");
  expect(sql).toContain("public.manage_membership_v1(p_gym_id,p_membership_id,p_action)");
  expect(sql).toContain("ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY");
  expect(sql).not.toMatch(/redeem_pilot|subscription_tier|UPDATE public.accounts|UPDATE public.payments|SET agreed_fee|GRANT DELETE/i);
  expect(verification).not.toMatch(/^\s*(ALTER|UPDATE|CREATE|INSERT|DELETE|DROP|GRANT|REVOKE)\b/im);
  const harness = readFileSync("tests/integration/sec05-storage-staging.mjs", "utf8");
  expect(harness).toContain("await verifyFinalA(");
  expect(harness).not.toContain("await verifyPersistence(");
});
