import { describe, it, expect, beforeAll } from "vitest";
import { getIsolatedStagingClients } from "../helpers/supabase-test-client";
import crypto from "node:crypto";
import { recoverFinalB } from "./final-b-cleanup.mjs";

describe("Phase 2 Invitations & Token Verification Suite", () => {
  let supabase: ReturnType<typeof getIsolatedStagingClients>;

  beforeAll(() => {
    supabase = getIsolatedStagingClients();
  });

  function hashToken(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken).digest("hex");
  }

  it("TEST-P2-014: Unknown token returns the approved minimal response", async () => {
    const bogusHash = hashToken("non_existent_raw_token_xyz_123");
    const { data, error } = await supabase.anonClient.rpc("verify_invitation_token", {
      p_token_hash: bogusHash,
    });

    expect(error).toBeNull();
    expect(data).toEqual({ valid: false, error: "Invitation expired or not found" });
  });

  it("Token hashing algorithm is deterministic and SHA-256 compliant", () => {
    const token = "gym_invite_test_token_456";
    const hash1 = hashToken(token);
    const hash2 = hashToken(token);
    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64); // 256 bits in hex
  });

  it("rejects replay and preserves the original recipient and branch assignment", async () => {
    const marker = "final-b-" + crypto.randomUUID();
    console.log("Invitation fixture marker", marker);
    const admin = supabase.serviceClient;
    const users: string[] = [];
    const create = async (label: string) => {
      const email = marker + "-" + label + "@gymapra-test.local";
      const password = crypto.randomUUID() + "Aa1!";
      const created = await admin.auth.admin.createUser({
        email, password, email_confirm: true, app_metadata: { final_b_run: marker },
      });
      if (created.error) throw created.error;
      users.push(created.data.user.id);
      const client = supabase.createAnonSessionClient();
      const login = await client.auth.signInWithPassword({ email, password });
      if (login.error) throw login.error;
      expect(login.data.user.id).toBe(created.data.user.id);
      return { client, email, id: created.data.user.id };
    };
    const errors: unknown[] = [];
    try {
      const owner = await create("owner");
      const recipient = await create("recipient");
      const { data: gym } = await owner.client.rpc("onboard_workspace_v1", {
        p_full_name: "Owner", p_gym_name: marker, p_branch_name: "Main", p_phone: null, p_code: null,
      }).throwOnError();
      const token = hashToken(crypto.randomUUID());
      await owner.client.from("invitations").insert({
        gym_id: gym.gym_id, email: recipient.email, type: "staff", role: "staff", status: "pending",
        branch_ids: [gym.branch_id], invited_by: owner.id, token_hash: token,
      }).throwOnError();
      const accept = () => recipient.client.rpc("accept_staff_invitation_v2", { p_token_hash: token });
      const first = await accept().throwOnError();
      expect(first.data).toMatchObject({ success: true, gym_id: gym.gym_id, role: "staff" });
      const replay = await accept();
      expect(replay.error?.code).toBe("P0001");
      expect(replay.error?.message).toMatch(/invalid or expired invitation/i);
      const staff = await admin.from("gym_users").select("id,role,status")
        .match({ user_id: recipient.id, gym_id: gym.gym_id }).single().throwOnError();
      expect(staff.data).toMatchObject({ role:"staff", status:"active" });
      const branches = await admin.from("user_branch_access").select("branch_id")
        .eq("gym_user_id", staff.data.id).throwOnError();
      expect(branches.data).toEqual([{branch_id:gym.branch_id}]);
    } catch (error) {
      errors.push(error);
    }
    try {
      const result = await recoverFinalB(admin,marker,{ apply:true, approval:marker, expectedUsers:users });
      expect(result).toMatchObject({verifiedEmpty:true});
    } catch (error) {
      errors.push(error);
    }
    if (errors.length) throw new AggregateError(errors,"Invitation verification or cleanup failed");
  }, 120_000);
});
