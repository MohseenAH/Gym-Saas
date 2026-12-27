import { describe, it, expect } from "vitest";
import {
  detectPlanIntent,
  inferDefaultPriceForBucket,
  resolvePlanForRow,
  type ActiveBranchPlanRef,
} from "@/lib/migration/plan-intent";
import {
  addDaysInclusiveIST,
  addDaysIST,
  diffDaysInclusiveIST,
  parsePaymentStatusHint,
  parseSmartMigrationDate,
  parseSmartMigrationMoney,
  subtractDaysInclusiveIST,
  subtractDaysIST,
  triangulateOpeningFinancials,
} from "@/lib/migration/spreadsheet";

const BRANCH_PLANS: ActiveBranchPlanRef[] = [
  { id: "p-1m", name: "Monthly Standard", price: 1200, duration_days: 30 },
  { id: "p-3m", name: "Quarterly Gold", price: 3000, duration_days: 90 },
  { id: "p-6m", name: "Half-Yearly Pro", price: 5400, duration_days: 180 },
  { id: "p-12m", name: "Annual Fit", price: 9600, duration_days: 365 },
];

describe("Smart Plan Intent Matcher", () => {
  it("classifies messy plan strings into canonical duration buckets", () => {
    expect(detectPlanIntent("month plan").bucket).toBe("1m");
    expect(detectPlanIntent("1m").bucket).toBe("1m");
    expect(detectPlanIntent("monthly").bucket).toBe("1m");
    expect(detectPlanIntent("quarter").bucket).toBe("3m");
    expect(detectPlanIntent("3m").bucket).toBe("3m");
    expect(detectPlanIntent("half year").bucket).toBe("6m");
    expect(detectPlanIntent("6 months").bucket).toBe("6m");
    expect(detectPlanIntent("semi-annual").bucket).toBe("6m");
    expect(detectPlanIntent("annual").bucket).toBe("12m");
    expect(detectPlanIntent("1 year").bucket).toBe("12m");
    expect(detectPlanIntent("12m").bucket).toBe("12m");
  });

  it("extracts embedded price hints cleanly without confusing duration numbers", () => {
    const a = detectPlanIntent("3 months - 3500");
    expect(a.bucket).toBe("3m");
    expect(a.extractedPriceHint).toBe(3500);

    const b = detectPlanIntent("Quarter (₹2,500/-)");
    expect(b.bucket).toBe("3m");
    expect(b.extractedPriceHint).toBe(2500);

    const c = detectPlanIntent("30 days");
    expect(c.bucket).toBe("1m");
    expect(c.extractedPriceHint).toBeNull();
  });

  it("resolves plans by override > exact > intent bucket > needs_plan", () => {
    // Exact match
    const exact = resolvePlanForRow("Quarterly Gold", BRANCH_PLANS);
    expect(exact.source).toBe("exact");
    expect(exact.plan?.id).toBe("p-3m");

    // Intent auto-match
    const auto = resolvePlanForRow("quarter", BRANCH_PLANS);
    expect(auto.source).toBe("auto_matched");
    expect(auto.plan?.id).toBe("p-3m");

    // Explicit override beats auto-match
    const ov = resolvePlanForRow("quarter", BRANCH_PLANS, { quarter: "p-6m" });
    expect(ov.source).toBe("override");
    expect(ov.plan?.id).toBe("p-6m");

    // Explicit unassigned override
    const un = resolvePlanForRow("quarter", BRANCH_PLANS, {
      quarter: "__unassigned__",
    });
    expect(un.source).toBe("unassigned");
    expect(un.plan).toBeNull();

    // Missing plan suggests standard GymApra default plan
    const missing = resolvePlanForRow("annual", []);
    expect(missing.source).toBe("needs_plan");
    expect(missing.suggestedStandardPlan?.name).toBe("1 Year Plan");
  });

  it("infers default price from mode or median, falling back cleanly", () => {
    expect(inferDefaultPriceForBucket([1200, 1500, 1500, 1800], "1m")).toBe(1500);
    expect(inferDefaultPriceForBucket([2000, 3000], "3m")).toBe(2500);
    expect(inferDefaultPriceForBucket([], "6m")).toBe(4500);
    expect(inferDefaultPriceForBucket([], "12m")).toBe(8000);
  });
});

describe("Smart Migration Dates, Money & Financial Triangulation", () => {
  it("parses Indian date formats and Excel serials into strict YYYY-MM-DD", () => {
    expect(parseSmartMigrationDate("27/12/2026").isoDate).toBe("2026-12-27");
    expect(parseSmartMigrationDate("27-12-26").isoDate).toBe("2026-12-27");
    expect(parseSmartMigrationDate("27 Dec 2026").isoDate).toBe("2026-12-27");
    expect(parseSmartMigrationDate("2026-12-27").isoDate).toBe("2026-12-27");
    expect(parseSmartMigrationDate("5.1.2027").isoDate).toBe("2027-01-05");
    // Excel serial for 2026-12-27 is 46383
    expect(parseSmartMigrationDate(46383).isoDate).toBe("2026-12-27");
  });

  it("performs pure IST calendar date arithmetic and inclusive duration math", () => {
    expect(addDaysIST("2026-12-27", 30)).toBe("2027-01-26");
    expect(addDaysIST("2026-12-27", 90)).toBe("2027-03-27");
    expect(subtractDaysIST("2027-01-26", 30)).toBe("2026-12-27");

    // Inclusive helpers match calculateMembershipEndDate (durationDays - 1)
    expect(addDaysInclusiveIST("2026-12-01", 30)).toBe("2026-12-30");
    expect(subtractDaysInclusiveIST("2026-12-30", 30)).toBe("2026-12-01");
    expect(diffDaysInclusiveIST("2026-12-01", "2026-12-30")).toBe(30);
    expect(addDaysInclusiveIST("2026-10-01", 90)).toBe("2026-12-29");
    expect(diffDaysInclusiveIST("2026-10-01", "2026-12-29")).toBe(90);
  });

  it("matches standard GymApra plan names while keeping unknown labels unmatched", () => {
    const stdPlans: ActiveBranchPlanRef[] = [
      { id: "p-1m", name: "Monthly Standard", price: 1500, duration_days: 30 },
      { id: "p-3m", name: "Quarterly Fitness", price: 4000, duration_days: 90 },
      { id: "p-6m", name: "Half-Yearly Pro", price: 7500, duration_days: 180 },
      { id: "p-12m", name: "Annual Transformation", price: 14000, duration_days: 365 },
    ];
    expect(resolvePlanForRow("Monthly Standard", stdPlans).plan?.id).toBe("p-1m");
    expect(resolvePlanForRow("Quarterly Fitness", stdPlans).plan?.id).toBe("p-3m");
    expect(resolvePlanForRow("Half-Yearly Pro", stdPlans).plan?.id).toBe("p-6m");
    expect(resolvePlanForRow("Annual Transformation", stdPlans).plan?.id).toBe("p-12m");

    const unknown = resolvePlanForRow("VIP Platinum Ultra 9999", stdPlans);
    expect(unknown.source).toBe("needs_plan");
    expect(unknown.plan).toBeNull();
  });

  it("strips Indian rupee formatting cleanly while keeping blanks null", () => {
    expect(parseSmartMigrationMoney("₹ 4,500/-").amount).toBe(4500);
    expect(parseSmartMigrationMoney("Rs. 1,250.50").amount).toBe(1250.5);
    expect(parseSmartMigrationMoney("INR 800").amount).toBe(800);
    expect(parseSmartMigrationMoney("").amount).toBeNull();
  });

  it("triangulates opening balances accurately and rejects mismatches", () => {
    // Payment Status = Paid
    const paid = triangulateOpeningFinancials({
      agreedFee: 2500,
      openingPaidAmount: null,
      openingDueAmount: null,
      paymentStatusHint: parsePaymentStatusHint("Paid"),
    });
    expect(paid.agreedFee).toBe(2500);
    expect(paid.openingPaidAmount).toBe(2500);
    expect(paid.openingDueAmount).toBe(0);
    expect(paid.errors).toHaveLength(0);

    // Agreed + Paid => auto Due
    const partial = triangulateOpeningFinancials({
      agreedFee: 3000,
      openingPaidAmount: 1800,
      openingDueAmount: null,
      paymentStatusHint: null,
    });
    expect(partial.openingDueAmount).toBe(1200);
    expect(partial.errors).toHaveLength(0);

    // All blank => stays null (unknown balance invariant)
    const blank = triangulateOpeningFinancials({
      agreedFee: null,
      openingPaidAmount: null,
      openingDueAmount: null,
      paymentStatusHint: null,
    });
    expect(blank.agreedFee).toBeNull();
    expect(blank.openingPaidAmount).toBeNull();
    expect(blank.openingDueAmount).toBeNull();

    // Mismatched 3 values => clean rejection
    const bad = triangulateOpeningFinancials({
      agreedFee: 3000,
      openingPaidAmount: 1500,
      openingDueAmount: 1000,
      paymentStatusHint: null,
    });
    expect(bad.errors.length).toBeGreaterThan(0);
  });
});
