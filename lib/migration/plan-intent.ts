export type PlanDurationBucket = "1m" | "3m" | "6m" | "12m";

export interface StandardMigrationPlanDef {
  bucket: PlanDurationBucket;
  name: string;
  durationDays: number;
  fallbackPrice: number;
  minDays: number;
  maxDays: number;
}

export const STANDARD_MIGRATION_PLANS: readonly StandardMigrationPlanDef[] = [
  {
    bucket: "1m",
    name: "1 Month Plan",
    durationDays: 30,
    fallbackPrice: 1000,
    minDays: 28,
    maxDays: 31,
  },
  {
    bucket: "3m",
    name: "3 Months Plan",
    durationDays: 90,
    fallbackPrice: 2500,
    minDays: 85,
    maxDays: 95,
  },
  {
    bucket: "6m",
    name: "6 Months Plan",
    durationDays: 180,
    fallbackPrice: 4500,
    minDays: 175,
    maxDays: 186,
  },
  {
    bucket: "12m",
    name: "1 Year Plan",
    durationDays: 365,
    fallbackPrice: 8000,
    minDays: 360,
    maxDays: 366,
  },
] as const;

export const STANDARD_PLAN_BY_BUCKET: Record<
  PlanDurationBucket,
  StandardMigrationPlanDef
> = {
  "1m": STANDARD_MIGRATION_PLANS[0],
  "3m": STANDARD_MIGRATION_PLANS[1],
  "6m": STANDARD_MIGRATION_PLANS[2],
  "12m": STANDARD_MIGRATION_PLANS[3],
};

export interface ActiveBranchPlanRef {
  id: string;
  name: string;
  price: number;
  duration_days: number;
}

export interface DetectedPlanIntent {
  bucket: PlanDurationBucket | null;
  cleanedText: string;
  normalizedKey: string;
  extractedPriceHint: number | null;
}

const BUCKET_PHRASES: ReadonlyArray<{
  bucket: PlanDurationBucket;
  patterns: readonly RegExp[];
}> = [
  {
    bucket: "6m",
    patterns: [
      /\b(half\s*[-]?\s*year|half\s*[-]?\s*yearly|halfyear|semi\s*[-]?\s*annual|semi\s*[-]?\s*annually)\b/,
      /\b(6\s*m|6\s*mo|6\s*mos|6\s*month|6\s*months|6m|six\s*month|six\s*months)\b/,
      /\b(180\s*d|180\s*day|180\s*days|180d|182\s*days)\b/,
    ],
  },
  {
    bucket: "12m",
    patterns: [
      /\b(12\s*m|12\s*mo|12\s*mos|12\s*month|12\s*months|12m)\b/,
      /\b(1\s*y|1\s*yr|1\s*year|1year|one\s*year|yearly|annual|annually|year\s*plan|annual\s*plan|year)\b/,
      /\b(365\s*d|365\s*day|365\s*days|365d|360\s*days|366\s*days)\b/,
    ],
  },
  {
    bucket: "3m",
    patterns: [
      /\b(quarter|quarterly|quarter\s*plan|qtr)\b/,
      /\b(3\s*m|3\s*mo|3\s*mos|3\s*month|3\s*months|3m|three\s*month|three\s*months)\b/,
      /\b(90\s*d|90\s*day|90\s*days|90d)\b/,
    ],
  },
  {
    bucket: "1m",
    patterns: [
      /\b(1\s*m|1\s*mo|1\s*month|1month|1m|one\s*month|monthly|month\s*plan|1\s*month\s*plan|month)\b/,
      /\b(30\s*d|30\s*day|30\s*days|30d|31\s*days|28\s*days)\b/,
    ],
  },
];

export function normalizePlanKey(rawText: string): string {
  return (rawText || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Extracts duration intent (1m / 3m / 6m / 12m) and an optional embedded price hint
 * from messy gym spreadsheet labels such as `"3 months - 3500"` or `"Quarter (₹2,500/-)"`.
 */
export function detectPlanIntent(rawText: string): DetectedPlanIntent {
  const normalizedKey = normalizePlanKey(rawText);
  if (!normalizedKey) {
    return {
      bucket: null,
      cleanedText: "",
      normalizedKey: "",
      extractedPriceHint: null,
    };
  }

  let extractedPriceHint: number | null = null;
  let working = normalizedKey;

  // 1) Explicit currency-marked numbers: "₹2,500", "Rs. 3500/-", "INR 1500"
  const currencyMatch = working.match(
    /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:\/-)?/i
  );
  if (currencyMatch) {
    const val = Number(currencyMatch[1].replace(/,/g, ""));
    if (Number.isFinite(val) && val > 0 && val <= 999999) {
      extractedPriceHint = Math.round(val * 100) / 100;
    }
    working = working.replace(currencyMatch[0], " ");
  } else {
    // 2) Trailing separator + price >= 100 (avoids confusing "30 days" or "12 months" with a price)
    const trailingPriceMatch = working.match(
      /[\s\-–—:(]+([1-9][0-9]{2,6}(?:\.[0-9]{1,2})?)\s*(?:\/-)?\s*\)?\s*$/
    );
    if (trailingPriceMatch) {
      const val = Number(trailingPriceMatch[1]);
      const isDays = /\b(?:d|day|days)\b/i.test(working.slice(trailingPriceMatch.index || 0));
      if (!isDays && Number.isFinite(val) && val >= 100 && val <= 999999) {
        extractedPriceHint = Math.round(val * 100) / 100;
        working = working.slice(0, trailingPriceMatch.index);
      }
    }
  }

  const cleanedText = working
    .replace(/[()[\]{},;:/\\_\-–—+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let bucket: PlanDurationBucket | null = null;
  for (const group of BUCKET_PHRASES) {
    if (group.patterns.some((rx) => rx.test(cleanedText))) {
      bucket = group.bucket;
      break;
    }
  }

  return {
    bucket,
    cleanedText,
    normalizedKey,
    extractedPriceHint,
  };
}

export function getBucketForDuration(days: number): PlanDurationBucket | null {
  for (const def of STANDARD_MIGRATION_PLANS) {
    if (days >= def.minDays && days <= def.maxDays) {
      return def.bucket;
    }
  }
  return null;
}

export function inferDefaultPriceForBucket(
  observedPrices: number[],
  bucket: PlanDurationBucket
): number {
  const clean = observedPrices.filter((n) => Number.isFinite(n) && n > 0);
  if (clean.length === 0) {
    return STANDARD_PLAN_BY_BUCKET[bucket].fallbackPrice;
  }

  // Prefer mode (most common fee) when there is a clear winner; otherwise median.
  const freq = new Map<number, number>();
  for (const price of clean) {
    const rounded = Math.round(price);
    freq.set(rounded, (freq.get(rounded) || 0) + 1);
  }
  let topPrice = clean[0];
  let topCount = 0;
  for (const [price, count] of freq.entries()) {
    if (count > topCount) {
      topCount = count;
      topPrice = price;
    }
  }
  if (topCount > 1) return topPrice;

  const sorted = [...clean].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? Math.round(sorted[mid])
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export type PlanResolutionSource =
  | "override"
  | "exact"
  | "auto_matched"
  | "needs_plan"
  | "unassigned";

export interface PlanResolutionOutcome {
  plan: ActiveBranchPlanRef | null;
  source: PlanResolutionSource;
  intent: DetectedPlanIntent;
  suggestedStandardPlan: StandardMigrationPlanDef | null;
  ambiguousExactMatch?: boolean;
}

/**
 * Resolves a spreadsheet plan label against the destination branch's active plans:
 * 1. Explicit user override (`userOverrides[normalizedKey]`, or `"__unassigned__"`)
 * 2. Exact normalized plan name match
 * 3. Intent bucket match (by plan duration tolerance OR plan name intent)
 * 4. Otherwise `"needs_plan"` with suggested standard GymApra default plan
 */
export function resolvePlanForRow(
  rawPlanText: string,
  activePlans: readonly ActiveBranchPlanRef[],
  userOverrides?: Record<string, string>
): PlanResolutionOutcome {
  const intent = detectPlanIntent(rawPlanText);
  if (!intent.normalizedKey) {
    return {
      plan: null,
      source: "unassigned",
      intent,
      suggestedStandardPlan: null,
    };
  }

  // 1. Explicit user override
  if (userOverrides && intent.normalizedKey in userOverrides) {
    const overrideVal = userOverrides[intent.normalizedKey];
    if (overrideVal === "__unassigned__") {
      return {
        plan: null,
        source: "unassigned",
        intent,
        suggestedStandardPlan: null,
      };
    }
    const found = activePlans.find((p) => p.id === overrideVal) || null;
    if (found) {
      return {
        plan: found,
        source: "override",
        intent,
        suggestedStandardPlan: intent.bucket
          ? STANDARD_PLAN_BY_BUCKET[intent.bucket]
          : null,
      };
    }
  }

  // 2. Exact normalized name match
  const exactMatches = activePlans.filter(
    (p) => normalizePlanKey(p.name) === intent.normalizedKey
  );
  if (exactMatches.length === 1) {
    return {
      plan: exactMatches[0],
      source: "exact",
      intent,
      suggestedStandardPlan: null,
    };
  }
  if (exactMatches.length > 1) {
    return {
      plan: null,
      source: "needs_plan",
      intent,
      suggestedStandardPlan: intent.bucket
        ? STANDARD_PLAN_BY_BUCKET[intent.bucket]
        : null,
      ambiguousExactMatch: true,
    };
  }

  // 3. Intent bucket match (duration tolerance OR plan name intent)
  if (intent.bucket) {
    const def = STANDARD_PLAN_BY_BUCKET[intent.bucket];
    const bucketCandidates = activePlans.filter((p) => {
      const durMatch =
        p.duration_days >= def.minDays && p.duration_days <= def.maxDays;
      const nameIntent = detectPlanIntent(p.name).bucket === intent.bucket;
      return durMatch || nameIntent;
    });

    if (bucketCandidates.length > 0) {
      const rawTokens = intent.cleanedText.split(" ").filter((t) => t.length >= 2);
      const ranked = [...bucketCandidates].sort((a, b) => {
        const aName = normalizePlanKey(a.name);
        const bName = normalizePlanKey(b.name);
        const aOverlap = rawTokens.filter((t) => aName.includes(t)).length;
        const bOverlap = rawTokens.filter((t) => bName.includes(t)).length;
        if (bOverlap !== aOverlap) return bOverlap - aOverlap;

        const aIsStd = aName === normalizePlanKey(def.name) ? 1 : 0;
        const bIsStd = bName === normalizePlanKey(def.name) ? 1 : 0;
        if (bIsStd !== aIsStd) return bIsStd - aIsStd;

        return a.price - b.price;
      });

      return {
        plan: ranked[0],
        source: "auto_matched",
        intent,
        suggestedStandardPlan: def,
      };
    }

    return {
      plan: null,
      source: "needs_plan",
      intent,
      suggestedStandardPlan: def,
    };
  }

  return {
    plan: null,
    source: "needs_plan",
    intent,
    suggestedStandardPlan: null,
  };
}
