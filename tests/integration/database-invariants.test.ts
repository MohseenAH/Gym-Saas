import { describe, it, expect, beforeAll } from "vitest";
import { getIsolatedStagingClients } from "../helpers/supabase-test-client";

// Read every ID in deterministic pages. Fail on truncation, inventory drift or transport errors.
async function inventory<T extends { id: string }>(page: (start: number, end: number) =>
  PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>) {
  const rows: T[] = [];
  let expected: number | null = null;
  do {
    const { data, count, error } = await page(rows.length, rows.length + 99);
    expect(error).toBeNull();
    if (!data || count === null) throw new Error("Incomplete invariant inventory");
    expected ??= count;
    expect(count).toBe(expected);
    if (!data.length && rows.length < count) throw new Error("Truncated invariant inventory");
    rows.push(...data);
  } while (rows.length < expected);
  expect(rows.length).toBe(expected);
  expect(new Set(rows.map(row => row.id)).size).toBe(expected);
  return rows;
}

describe("Database invariants across staging tenants", () => {
  let db: ReturnType<typeof getIsolatedStagingClients>["serviceClient"];
  beforeAll(() => { db = getIsolatedStagingClients().serviceClient; });

  it("requires a parent account for every gym", async () => {
    const accounts = await inventory((a,b) => db.from("accounts").select("id",{count:"exact"}).order("id").range(a,b));
    const gyms = await inventory((a,b) => db.from("gyms").select("id,account_id",{count:"exact"}).order("id").range(a,b));
    const ids = new Set(accounts.map(row => row.id));
    expect(gyms.filter(row => !ids.has(row.account_id))).toHaveLength(0);
  });

  it("requires a parent gym for every branch", async () => {
    const gyms = await inventory((a,b) => db.from("gyms").select("id",{count:"exact"}).order("id").range(a,b));
    const branches = await inventory((a,b) => db.from("branches").select("id,gym_id",{count:"exact"}).order("id").range(a,b));
    const ids = new Set(gyms.map(row => row.id));
    expect(branches.filter(row => !ids.has(row.gym_id))).toHaveLength(0);
  });

  it("requires timestamps for accepted invitations", async () => {
    const rows = await inventory((a,b) => db.from("invitations").select("id,accepted_at",{count:"exact"})
      .eq("status","accepted").order("id").range(a,b));
    expect(rows.filter(row => !row.accepted_at)).toHaveLength(0);
  });

  it("requires a single effective Starter owner including account-owner fallback", async () => {
    const accounts = await inventory((a,b) => db.from("accounts").select("id,owner_id",{count:"exact"})
      .eq("subscription_tier","starter").order("id").range(a,b));
    const gyms = await inventory((a,b) => db.from("gyms").select("id,account_id",{count:"exact"}).order("id").range(a,b));
    const owners = await inventory((a,b) => db.from("gym_users").select("id,gym_id,user_id",{count:"exact"})
      .eq("role","owner").eq("status","active").order("id").range(a,b));
    const primary = new Map(accounts.map(row => [row.id,row.owner_id]));
    for (const gym of gyms.filter(row => primary.has(row.account_id))) {
      const id = primary.get(gym.account_id);
      expect(id).toBeTruthy();
      expect(owners.filter(row => row.gym_id === gym.id && row.user_id !== id)).toHaveLength(0);
    }
  });

  it("allows at most one attendance record per member and day", async () => {
    const rows = await inventory((a,b) => db.from("attendance").select("id,member_id,check_in_date",{count:"exact"})
      .order("id").range(a,b));
    expect(new Set(rows.map(row => row.member_id + "/" + row.check_in_date)).size).toBe(rows.length);
  });
});
