export const DEFAULT_TRIAL_DAYS = 14;

// Validity of a term is distinct from access to an expired workspace.
export type SubscriptionStatus = "trial" | "active" | "past_due" | "canceled" | "expired";

export interface AccountState {
  status: SubscriptionStatus;
  trialEndsAt: Date;
  gracePeriodEndsAt?: Date;
}

export function evaluateAccountAccess(
  account: AccountState,
  now: Date = new Date()
): { allowed: boolean; isExpired: boolean; daysRemaining: number } {
  if (account.status === "active") {
    return { allowed: true, isExpired: false, daysRemaining: Infinity };
  }

  if (account.status === "trial") {
    const diffMs = account.trialEndsAt.getTime() - now.getTime();
    const daysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

    if (diffMs > 0) {
      return { allowed: true, isExpired: false, daysRemaining };
    }
    return { allowed: false, isExpired: true, daysRemaining: 0 };
  }

  if (account.status === "past_due" && account.gracePeriodEndsAt) {
    const inGrace = account.gracePeriodEndsAt.getTime() > now.getTime();
    return { allowed: inGrace, isExpired: !inGrace, daysRemaining: 0 };
  }

  return { allowed: false, isExpired: true, daysRemaining: 0 };
}

export type AccountTerms = {
  kind: "paid" | "pilot" | "trial" | "legacy";
  tier: "starter" | "pro" | "enterprise";
  ends_at: string | null;
  as_of: string;
  is_active: boolean | null;
  limits: Record<"branches" | "members" | "staff", number | null>;
};

export function resolveTermStatus(terms?: AccountTerms | null) {
  const end = terms?.ends_at && new Date(terms.ends_at);
  const now = new Date(terms?.as_of ?? "");
  if (!terms || !end || !Number.isFinite(end.getTime() - now.getTime())) {
    return { isPilot: false, isActive: false, daysRemaining: 0, badgeText: "Plan unavailable" };
  }
  const validity = evaluateAccountAccess({ status: "trial", trialEndsAt: end }, now);
  const active = terms.is_active === true && validity.allowed;
  const label = { paid: "Subscription", trial: "Starter trial", pilot: "Pro pilot", legacy: "Plan" }[terms.kind];
  return {
    isPilot: terms.kind === "pilot",
    isActive: active,
    daysRemaining: active ? validity.daysRemaining : 0,
    badgeText: active ? `${label} (${validity.daysRemaining}d left)` : `${label} expired`,
  };
}
