import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { loadWorkspaceAccess, resolvePostLoginRedirect } from "@/lib/auth/redirect";
import { updateSession } from "@/lib/supabase/middleware";

const fake = vi.hoisted(() => ({ claims: vi.fn(), client: vi.fn(), user: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({auth: {getClaims: fake.claims}}) }));
vi.mock("@/lib/supabase/server", () => ({createClient: fake.client, getCachedUser: fake.user}));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error("Redirect " + path); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const owner = { id: "me" };
const gym = { id: "g", name: "Gym" };
const staff = { role: "manager", gym_id: "g", gyms: gym, status: "active" };
const member = { id: "m", status: "active", branches: { gym_id: "g" } };
const portal = { gym_id: "g", member_status: "active" };

function client(rows: Record<string, unknown[]> = {}, failure = "") {
  function response(name: string) {
    return name === failure ? { data: null, error: { code: "denied" } } : { data: rows[name] ?? [], error: null };
  }
  return {
    from: (name: string) => ({
      select: () => ({eq: (key: string, value: string) => {
        expect(key).toBe(name === "accounts" ? "owner_id" : "user_id");
        expect(value).toBe(owner.id);
        return Promise.resolve(response(name));
      }}),
    }),
    rpc: vi.fn(async (name: string) => name === "get_member_receipt_workspaces_v1"
      ? response("receipts") : { data: { gym_id: "new", branch_id: "branch", account_id: "account" }, error: null }),
  };
}
const route = (rows: Record<string, unknown[]>, fail?: string) =>
  resolvePostLoginRedirect(client(rows, fail) as never, owner);

describe("Server workspace resolution", () => {
  it("routes successful empty reads to gym setup", async () => {
    expect(await route({})).toEqual({ type: "onboarding", path: "/onboarding" });
  });
  it.each(["accounts", "gym_users", "members", "receipts"])("fails closed on %s lookup failure", async table => {
    expect((await route({}, table)).type).toBe("unavailable");
  });
  it.each(["manager","staff","trainer","partner"])("routes one active %s to the dashboard", async role => {
    expect((await route({ gym_users:[{ ...staff, role }] })).path).toBe("/app/g/dashboard");
  });
  it("deduplicates owner and staff, including a suspended secondary role", async () => {
    const accounts = [{ gyms: [gym] }];
    expect((await route({ accounts, gym_users:[staff] })).path).toBe("/app/g/dashboard");
    expect((await route({ accounts, gym_users:[{...staff,status:"suspended"}] })).type).toBe("staff");
    expect((await route({ accounts:[{ gyms:[gym,{ id:"g2" }] }] })).type).toBe("selector");
  });
  it("denies suspended, orphaned owner and missing gym relationships", async () => {
    expect((await route({ gym_users:[{...staff,status:"suspended"}] })).type).toBe("suspended");
    expect((await route({ gym_users:[{...staff,role:"owner"}] })).type).toBe("suspended");
    expect((await route({ gym_users:[{...staff,gyms:null}] })).type).toBe("unavailable");
  });
  it("deduplicates member destinations, preserves distinct staff access and requires P1 approval", async () => {
    const rows = { members: [member, { ...member, id:"m2" }], receipts: [portal] };
    expect((await route(rows)).path).toBe("/portal/g/dashboard");
    const access = await loadWorkspaceAccess(client({...rows, gym_users:[staff]}) as never, owner.id);
    expect(access.destination.type).toBe("selector");
    expect(access.validMemberPortals).toHaveLength(1);
    expect((await route({ members: [member] })).type).toBe("suspended");
  });
  it("strips stale notices on authenticated redirects and requires login after cookie removal", async () => {
    fake.claims.mockResolvedValue({ data: { claims: { sub: owner.id } } });
    const request = new NextRequest("https://gymapra.com/login?notice=auth_failed&error=stale");
    request.cookies.set("sb-test", "synthetic");
    expect((await updateSession(request)).headers.get("location")).toBe("https://gymapra.com/select-workspace");
    for (const path of ["/onboarding", "/app/g/dashboard", "/select-workspace"]) {
      const res = await updateSession(new NextRequest("https://gymapra.com" + path));
      expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    }
  });
  it("checks existing access before provisioning and uses the canonical optional-code contract", async () => {
    const { completeOnboardingAction } = await import("@/lib/actions/onboarding");
    const form = new FormData();
    form.set("fullName", "Test Owner"); form.set("gymName", "Test Gym"); form.set("phone", "1234567890");
    fake.user.mockResolvedValue(owner);
    const existing = client({ gym_users: [staff] });
    fake.client.mockResolvedValueOnce(existing);
    await expect(completeOnboardingAction(form)).rejects.toThrow("Redirect /app/g/dashboard");
    expect(existing.rpc).toHaveBeenCalledTimes(1);
    const fresh = client();
    fake.client.mockResolvedValueOnce(fresh);
    await expect(completeOnboardingAction(form)).rejects.toThrow("Redirect /app/new/dashboard");
    expect(fresh.rpc).toHaveBeenLastCalledWith("onboard_workspace_v1", {
      p_full_name:"Test Owner",p_gym_name:"Test Gym",p_phone:"1234567890",p_branch_name:"Main Branch",p_code:null,
    });
  });
});
