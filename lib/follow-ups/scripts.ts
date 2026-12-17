export type FollowUpScriptCategory =
  | "expiry"
  | "renewal"
  | "outstanding_dues"
  | "promise_to_pay"
  | "welcome"
  | "general";

export interface FollowUpScriptItem {
  id?: string;
  key: string;
  title: string;
  category: FollowUpScriptCategory;
  categoryLabel: string;
  template: string;
  isDefault: boolean;
  isActive: boolean;
}

export const SCRIPT_CATEGORY_LABELS: Record<FollowUpScriptCategory, string> = {
  expiry: "Expiry reminders",
  renewal: "Renewal reminders",
  outstanding_dues: "Outstanding dues",
  promise_to_pay: "Promise-to-pay",
  welcome: "Welcome messages",
  general: "General follow-ups",
};

export const SUPPORTED_SCRIPT_VARIABLES = [
  "memberName",
  "planName",
  "dueAmount",
  "dueDate",
  "statusInfo",
  "gymName",
  "promiseDate",
  "promiseAmount",
] as const;

const SUPPORTED_VAR_SET = new Set<string>(SUPPORTED_SCRIPT_VARIABLES);

export const DEFAULT_FOLLOW_UP_SCRIPTS: Record<string, FollowUpScriptItem> = {
  gentle: {
    key: "gentle",
    title: "Expiry reminder",
    category: "expiry",
    categoryLabel: SCRIPT_CATEGORY_LABELS.expiry,
    template:
      "Hi {memberName}, friendly reminder from {gymName} regarding your {planName} membership ({statusInfo}). Please drop by the desk or reply here to renew smoothly.",
    isDefault: true,
    isActive: true,
  },
  urgent: {
    key: "urgent",
    title: "Expired renewal follow-up",
    category: "renewal",
    categoryLabel: SCRIPT_CATEGORY_LABELS.renewal,
    template:
      "Hi {memberName}, your {planName} membership at {gymName} has expired ({statusInfo}). Renew today to continue uninterrupted gym access.",
    isDefault: true,
    isActive: true,
  },
  partial: {
    key: "partial",
    title: "Pending balance reminder",
    category: "outstanding_dues",
    categoryLabel: SCRIPT_CATEGORY_LABELS.outstanding_dues,
    template:
      "Hi {memberName}, you have a remaining balance of ₹{dueAmount} for your {planName} membership at {gymName}. Kindly settle it at the front desk or via UPI.",
    isDefault: true,
    isActive: true,
  },
  promise_reminder: {
    key: "promise_reminder",
    title: "Promise-to-pay follow-up",
    category: "promise_to_pay",
    categoryLabel: SCRIPT_CATEGORY_LABELS.promise_to_pay,
    template:
      "Hi {memberName}, gentle check-in from {gymName} regarding your planned payment on {promiseDate} for {planName}. Let us know if you need any help.",
    isDefault: true,
    isActive: true,
  },
  welcome_checkin: {
    key: "welcome_checkin",
    title: "New member welcome",
    category: "welcome",
    categoryLabel: SCRIPT_CATEGORY_LABELS.welcome,
    template:
      "Welcome to {gymName}, {memberName}! Your {planName} plan is active. Reach out anytime for workout support or schedule help.",
    isDefault: true,
    isActive: true,
  },
  general_checkin: {
    key: "general_checkin",
    title: "General check-in",
    category: "general",
    categoryLabel: SCRIPT_CATEGORY_LABELS.general,
    template:
      "Hi {memberName}, checking in from {gymName}. Hope your training is going well—reply here if you need assistance with your {planName} plan.",
    isDefault: true,
    isActive: true,
  },
};

export function validateScriptTemplate(template: string): {
  valid: boolean;
  unknownVariables: string[];
  error?: string;
} {
  const trimmed = template.trim();
  if (!trimmed) {
    return { valid: false, unknownVariables: [], error: "Message template cannot be empty." };
  }
  if (trimmed.length > 1000) {
    return { valid: false, unknownVariables: [], error: "Message template cannot exceed 1000 characters." };
  }

  const unknown: string[] = [];
  const matches = trimmed.matchAll(/\{([^{}]+)\}/g);
  for (const match of matches) {
    const varName = match[1]?.trim();
    if (varName && !SUPPORTED_VAR_SET.has(varName) && !unknown.includes(varName)) {
      unknown.push(varName);
    }
  }

  if (unknown.length > 0) {
    return {
      valid: false,
      unknownVariables: unknown,
      error: `Unsupported variable(s): ${unknown.map((v) => `{${v}}`).join(", ")}`,
    };
  }

  return { valid: true, unknownVariables: [] };
}

export interface ScriptInterpolationContext {
  fullName?: string | null;
  planName?: string | null;
  dueAmount?: number | null;
  isBalanceKnown?: boolean;
  formattedEndDate?: string | null;
  statusInfo?: string | null;
  gymName?: string | null;
  promiseDateLabel?: string | null;
  promiseAmount?: number | null;
}

export function interpolateFollowUpScript(
  template: string,
  ctx: ScriptInterpolationContext
): string {
  const memberName = ctx.fullName?.trim() || "Member";
  const planName = ctx.planName?.trim() || "your membership";
  const gymName = ctx.gymName?.trim() || "our gym";
  const dueDate = ctx.formattedEndDate?.trim() || "the upcoming renewal date";
  const statusInfo = ctx.statusInfo?.trim() || "membership update";

  // Never fabricate ₹0 for unknown historical balances
  const dueAmount =
    ctx.isBalanceKnown === false || ctx.dueAmount === null || ctx.dueAmount === undefined
      ? "your pending balance"
      : Math.max(0, Number(ctx.dueAmount)).toLocaleString("en-IN");

  const promiseDate = ctx.promiseDateLabel?.trim() || "the scheduled date";
  const promiseAmount =
    ctx.promiseAmount !== null && ctx.promiseAmount !== undefined && Number.isFinite(ctx.promiseAmount)
      ? Math.max(0, Number(ctx.promiseAmount)).toLocaleString("en-IN")
      : dueAmount;

  return template
    .replace(/\{memberName\}/g, memberName)
    .replace(/\{planName\}/g, planName)
    .replace(/\{dueAmount\}/g, dueAmount)
    .replace(/\{dueDate\}/g, dueDate)
    .replace(/\{statusInfo\}/g, statusInfo)
    .replace(/\{gymName\}/g, gymName)
    .replace(/\{promiseDate\}/g, promiseDate)
    .replace(/\{promiseAmount\}/g, promiseAmount);
}

export function isMissingFollowUpTableError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = String(error.code || "").toUpperCase();
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42883" ||
    code === "PGRST202" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("could not find the function")
  );
}
