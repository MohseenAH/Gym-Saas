import { randomInt, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { test as base, expect, type Page } from "@playwright/test";
import { cleanupRun, recoverSmokeRun, stagingAdmin } from "./cleanup.mjs";
import { failureLog, faultFile, local, staging } from "./environment.mjs";

export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
export const shift = (date: string, days: number) =>
  new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
export const phone = () => "98" + randomInt(10000000, 100000000);
export type User = { id: string; email: string; password: string };
export type GymOptions = { branches?: 1 | 2; branchName?: string };
export type Gym = {
  id: string;
  branch: string;
  other: string | null;
  owner: User;
  name: string;
  branchCount: 1 | 2;
};
export type TwoBranchGym = Gym & { other: string; branchCount: 2 };
export type SingleBranchGym = Gym & { other: null; branchCount: 1 };

function checked<T>(result: { data: T; error: { code?: string } | null }, label: string): NonNullable<T> {
  if (result.error || result.data == null) throw Error(label + " failed (" + (result.error?.code || "missing data") + ")");
  return result.data;
}

export class Run {
  readonly tag = randomUUID().slice(0, 12);
  private users = new Set<string>();
  private owners = new Set<string>();
  private db = stagingAdmin();

  async rows(table: string, match: Record<string, string>) {
    if (!Object.keys(match).length || Object.values(match).some(v => !v)) throw Error("Missing fixture scope");
    return checked(await this.db.from(table).select("*").match(match), "read " + table);
  }

  async one(table: string, match: Record<string, string>) {
    const rows = await this.rows(table, match);
    expect(rows.length, table + " row count").toBe(1);
    return rows[0];
  }

  async insert(table: string, values: Record<string, unknown>): Promise<string> {
    const row = checked(await this.db.from(table).insert(values).select("id").single(), "seed " + table);
    if (!row.id) throw Error("Missing fixture ID");
    return row.id;
  }

  async user(label: string, email = label + "-" + this.tag + "@gymapra-test.local"): Promise<User> {
    const password = "Smk!9-" + randomUUID();
    // Preallocate the ID so a lost create response can still be reconciled.
    const requested = randomUUID();
    this.users.add(requested);
    const { data: { user }, error } = await this.db.auth.admin.createUser({
      id: requested, app_metadata: { smoke_run: this.tag }, email, password, email_confirm: true, user_metadata: { full_name: "Smoke " + label },
    });
    if (error) throw Error("Verified fixture user creation failed (" + (error.code || "auth error") + ")");
    if (!user?.id) throw Error("Missing auth ID");
    this.users.add(user.id);
    if (user.app_metadata.smoke_run !== this.tag) throw Error("Auth fixture marker missing");
    if (label === "owner" || label === "foreign") this.owners.add(user.id);
    return { id: user.id, email, password };
  }

  async gym(label?: "owner" | "foreign"): Promise<TwoBranchGym>;
  async gym(
    label: "owner" | "foreign",
    options: { branches: 1; branchName?: string }
  ): Promise<SingleBranchGym>;
  async gym(
    label: "owner" | "foreign",
    options: { branches?: 2; branchName?: string }
  ): Promise<TwoBranchGym>;
  async gym(
    label: "owner" | "foreign" = "owner",
    options: GymOptions = {}
  ): Promise<Gym> {
    const branchCount = options.branches ?? 2;
    if (branchCount !== 1 && branchCount !== 2) {
      throw Error("Unsupported fixture branch count: " + String(branchCount));
    }
    const owner = await this.user(label);
    await this.insert("profiles", { id: owner.id, full_name: "Smoke Owner" });
    const account = await this.insert("accounts", { owner_id: owner.id, subscription_tier: "starter" });
    const name = "Smoke " + label + " " + this.tag;
    const id = await this.insert("gyms", { account_id: account, name });
    const branch = await this.insert("branches", {
      gym_id: id,
      name: options.branchName || "Smoke Central",
    });
    const other =
      branchCount === 2 ? await this.insert("branches", { gym_id: id, name: "Smoke West" }) : null;
    await this.insert("gym_users", { gym_id: id, user_id: owner.id, role: "owner", status: "active" });
    return { id, branch, other, owner, name, branchCount };
  }

  async employee(g: Gym, role: "manager" | "partner" | "trainer" | "staff", scope: "assigned" | "unassigned" | "suspended" = "assigned") {
    const user = await this.user(role + "-" + scope);
    await this.insert("profiles", { id: user.id, full_name: "Smoke " + role });
    const id = await this.insert("gym_users", { gym_id: g.id, role, user_id: user.id,
      status: scope === "suspended" ? "suspended" : "active" });
    if (scope !== "unassigned" && role !== "partner")
      await this.insert("user_branch_access", { gym_user_id: id, branch_id: g.branch });
    return user;
  }

  plan(g: Gym) {
    return this.insert("membership_plans", { branch_id: g.branch, name: "Smoke Monthly", duration_days: 30, price: 1000, is_active: true });
  }

  member(g: Gym, name: string, branch = g.branch, extra: Record<string, unknown> = {}) {
    return this.insert("members", { gym_id: g.id, branch_id: branch, full_name: name, phone: phone(), status: "active", ...extra });
  }

  async contract(g: Gym, plan: string, amount = 0, name = "Smoke Member") {
    const member = await this.member(g, name);
    const start = shift(today(), -5);
    const end = shift(start, 29);
    const membership = await this.insert("memberships", { gym_id: g.id, branch_id: g.branch, member_id: member,
      plan_id: plan, status: "active", agreed_fee: 1000, start_date: start, end_date: end, is_imported: false });
    if (amount) await this.insert("payments", { gym_id: g.id, branch_id: g.branch, member_id: member,
      membership_id: membership, amount, payment_method: "cash", payment_date: today(), created_by: g.owner.id,
      payment_status: amount === 1000 ? "paid" : "partial", status: amount === 1000 ? "paid" : "partial" });
    return { member, membership, start, end };
  }

  async cleanup(checkInventory = false) {
    if (checkInventory) await recoverSmokeRun(this.db, this.tag);
    await cleanupRun(this.db, this.tag, this.owners, this.users);
    if (checkInventory) {
      expect(await recoverSmokeRun(this.db, this.tag)).toMatchObject({
        users: 0, owners: 0, accounts: 0, gyms: 0, branches: 0, gymUsers: 0, members: 0, profiles: 0,
      });
      console.log("Owner cleanup verified", this.tag);
    }
  }
}

export async function verify(page: Page) {
  await page.goto(local + "/smoke-control");
  await expect(page.getByText("Both clients verified")).toBeVisible();
}

export const test = base.extend<{ run: Run; evidence: void }>({
  evidence: [async ({ page }, runTest, info) => {
    await runTest();
    if (info.status !== info.expectedStatus && !page.isClosed()) {
      const path = info.outputPath("failure.png");
      await page.screenshot({ path, timeout: 8000, mask: [
        page.locator("input[type=password], #login-password, input[readonly], textarea"),
        page.getByText(/\/invite\/staff\/|[a-f0-9]{64}/i),
      ] });
      await info.attach("failure", { path, contentType: "image/png" });
    }
  }, { auto: true }],
  run: [async ({ page, context, baseURL }, runTest, info) => {
    if (info.config.maxFailures !== 1) throw Error("Smoke requires fail-fast execution");
    if (info.retry || info.config.workers !== 1 || info.project.retries !== 0) throw Error("Smoke requires one worker and zero retries");
    if (baseURL !== local || process.env.GYMAPRA_SMOKE_APPROVED !== "YES_STAGING_SMOKE")
      throw Error("Owner-approved staging run required");
    const errors: string[] = [];
    const ownerAcceptance = info.title.startsWith("OWN-");
    const offset = readFileSync(failureLog, "utf8").length;
    await context.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      // Next dev streams Flight tails that Chromium cancels on refresh/navigation.
      // Read the real action once in full. Never replay a POST or follow a redirect.
      if (ownerAcceptance && url.origin === local && request.method() === "POST" && request.headers()["next-action"]) {
        try {
          const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 75_000 });
          await route.fulfill({ response });
        } catch {
          errors.push("local server action transfer failed");
          await route.abort();
        }
        return;
      }
      if (url.origin === local || (url.origin === staging && !/^\/auth\/v1\/(signup|recover|otp|invite)/.test(url.pathname)))
        return route.continue();
      errors.push("disallowed browser origin or delivery request");
      return route.abort();
    });
    page.on("pageerror", () => errors.push("uncaught page exception"));
    page.on("response", response => {
      const url = new URL(response.url());
      if (response.status() >= 500 || (response.status() >= 400 &&
        (url.origin === staging || response.request().method() === "POST" || response.request().isNavigationRequest())))
        errors.push("unexpected browser response " + response.status());
    });
    page.on("requestfailed", req => {
      const failure = req.failure()?.errorText ?? "";
      if (failure === "net::ERR_ABORTED" && req.method() !== "POST") return;
      const url = new URL(req.url());
      const origin = url.origin === local ? "loopback" : url.origin === staging ? "staging" : "external";
      const path = url.pathname.split("/").slice(1, 5)
        .map(part => /^[a-z_-]{1,24}$/.test(part) ? part : "*").join("/");
      const code = failure.match(/^net::ERR_[A-Z_]+/)?.[0] ?? "unknown";
      errors.push(`browser request failed ${req.method()} ${req.resourceType()} ${origin}/${path} ${code}`);
    });
    await verify(page);
    const run = new Run();
    if (ownerAcceptance) console.log("Owner fixture marker", run.tag);
    try { await runTest(run); }
    finally {
      try { writeFileSync(faultFile, ""); }
      finally { await run.cleanup(ownerAcceptance); }
      const events = readFileSync(failureLog, "utf8").slice(offset).split("\n").filter(Boolean);
      expect([...errors, ...events.filter(e => e !== "intentional read outage" || !info.title.startsWith("SMK-10b "))], "browser/server faults").toEqual([]);
    }
  }, { timeout: 180_000 }],
});

export { expect };
