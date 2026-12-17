"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Phone } from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";

export type MemberStatusTone =
  | "active"
  | "expiring"
  | "expired"
  | "upcoming"
  | "trial"
  | "unassigned"
  | "frozen"
  | "cancelled"
  | "inactive"
  | "suspended";

export type SemanticBadgeTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral";

export interface MemberStatusMeta {
  label: string;
  tone: SemanticBadgeTone;
}

export interface ExpandableMemberFact {
  label: string;
  value: ReactNode;
  tone?: "default" | "warning" | "danger" | "success";
}

export interface ExpandableMemberCardProps {
  /** Member display name (internal member IDs are intentionally never rendered visually). */
  fullName: string;
  /** Optional profile photo URL; falls back cleanly to initials when absent. */
  avatarUrl?: string | null;
  /** Semantic member lifecycle status. */
  status: MemberStatusTone;
  /** Optional custom badge label overriding the default label for `status`. */
  statusLabel?: string;
  /** Assigned plan name when present; omit if unknown or unassigned. */
  planName?: string | null;
  /** Branch name displayed only when `showBranch` is true. */
  branchName?: string | null;
  /** Show branch name (should only be enabled for multi-branch workspaces). */
  showBranch?: boolean;
  /** Phone number used to generate Call / WhatsApp actions when permitted. */
  phone?: string | null;
  /** Label for validity/expiry fact (e.g. "Expires", "Expired on", "Trial ends"). */
  expiryLabel?: string | null;
  /** Formatted expiry date or remaining text; omitted cleanly when unavailable. */
  expiryValue?: string | null;
  /** Optional emphasis tone for the expanded expiry value. */
  expiryTone?: "default" | "warning" | "danger" | "success";
  /** Optional last visit string; omitted cleanly when attendance data is unavailable. */
  lastVisit?: string | null;
  /** Verified balance due in INR; pass `null`/`undefined` when unknown so ₹0 is never fabricated. */
  pendingBalance?: number | null;
  /** Custom label for the balance fact (defaults to "Pending fees"). */
  pendingBalanceLabel?: string;
  /** Hide financial fields/dues when the viewer lacks financial permission. */
  showFinancials?: boolean;
  /** Display contact phone inside expanded facts when available and allowed. */
  showContactDetails?: boolean;
  /** Optional extra facts appended when supplied by caller pages. */
  extraFacts?: ExpandableMemberFact[];
  /** Collapsed summary density: "standard" shows concise validity/due summary; "minimal" hides it. */
  variant?: "standard" | "minimal";
  /** Controlled expansion state. */
  expanded?: boolean;
  /** Initial uncontrolled expansion state. */
  defaultExpanded?: boolean;
  /** Callback when the header toggle is activated. */
  onToggleExpand?: (nextExpanded: boolean) => void;
  /** Destination route for "View profile". */
  profileHref?: string | null;
  /** Optional click handler for "View profile" if not navigating via Link. */
  onViewProfile?: () => void;
  /** Optional override click handler for Call action. */
  onCall?: () => void;
  /** Optional override click handler for WhatsApp action. */
  onWhatsApp?: () => void;
  /** Permission guards for actions. */
  canCall?: boolean;
  canWhatsApp?: boolean;
  canViewProfile?: boolean;
  className?: string;
}

const BADGE_CLASSES: Record<SemanticBadgeTone, string> = {
  success: "bg-success-bg text-success-foreground border-success-border",
  warning: "bg-warning-bg text-warning-foreground border-warning-border",
  danger:
    "bg-destructive-bg text-destructive-foreground border-destructive-border",
  info: "bg-info-bg text-info-foreground border-info-border",
  neutral: "bg-muted text-muted-foreground border-border",
};

const FACT_TONE_CLASSES: Record<
  NonNullable<ExpandableMemberFact["tone"]>,
  string
> = {
  default: "text-card-foreground",
  warning: "text-warning-foreground",
  danger: "text-destructive-foreground",
  success: "text-success-foreground",
};

const DEFAULT_STATUS_META: Record<MemberStatusTone, MemberStatusMeta> = {
  active: { label: "Active", tone: "success" },
  expiring: { label: "Expiring soon", tone: "warning" },
  expired: { label: "Expired", tone: "danger" },
  upcoming: { label: "Upcoming", tone: "info" },
  trial: { label: "Trial", tone: "info" },
  unassigned: { label: "Unassigned", tone: "neutral" },
  frozen: { label: "Frozen", tone: "info" },
  cancelled: { label: "Cancelled", tone: "danger" },
  inactive: { label: "Inactive", tone: "neutral" },
  suspended: { label: "Suspended", tone: "danger" },
};

export function getMemberCardStatusMeta(
  status: MemberStatusTone,
  customLabel?: string
): MemberStatusMeta {
  const base = DEFAULT_STATUS_META[status] ?? {
    label: "Unassigned",
    tone: "neutral" as const,
  };
  return customLabel ? { ...base, label: customLabel } : base;
}

export function getInitials(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return initials || "?";
}

export function formatTelHref(phone?: string | null): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, "");
  return cleaned ? `tel:${cleaned}` : null;
}

export function formatWhatsAppHref(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}`;
}

interface MemberCardGridProps {
  children?: ReactNode;
  className?: string;
  ariaLabel?: string;
}

/**
 * Responsive grid container for ExpandableMemberCard.
 * Uses `items-start` so expanding a single card never stretches sibling cards in the same row.
 */
export function MemberCardGrid({
  children,
  className = "",
  ariaLabel,
}: MemberCardGridProps) {
  return (
    <div
      aria-label={ariaLabel}
      className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 items-start ${className}`.trim()}
    >
      {children}
    </div>
  );
}

/**
 * Universal expandable member card aligned with GymApra's 4 solid themes.
 * Displays member identity, plan (when assigned), optional multi-branch label,
 * semantic status badge, expandable verified facts, and permission-aware actions
 * without exposing internal database IDs.
 */
export function ExpandableMemberCard({
  fullName,
  avatarUrl,
  status,
  statusLabel,
  planName,
  branchName,
  showBranch = false,
  phone,
  expiryLabel,
  expiryValue,
  expiryTone = "default",
  lastVisit,
  pendingBalance,
  pendingBalanceLabel = "Pending fees",
  showFinancials = true,
  showContactDetails,
  extraFacts,
  variant = "standard",
  expanded: controlledExpanded,
  defaultExpanded = false,
  onToggleExpand,
  profileHref,
  onViewProfile,
  onCall,
  onWhatsApp,
  canCall = true,
  canWhatsApp = true,
  canViewProfile = true,
  className = "",
}: ExpandableMemberCardProps) {
  const detailsId = useId();
  const [uncontrolledExpanded, setUncontrolledExpanded] =
    useState(defaultExpanded);

  const isControlled = typeof controlledExpanded === "boolean";
  const isExpanded = isControlled ? controlledExpanded : uncontrolledExpanded;

  const statusMeta = getMemberCardStatusMeta(status, statusLabel);
  const badgeClass = BADGE_CLASSES[statusMeta.tone];
  const displayName = fullName.trim() || "Unnamed member";
  const initials = getInitials(displayName);
  const resolvedPlanName = planName?.trim() ? planName.trim() : null;
  const resolvedBranchName =
    showBranch && branchName?.trim() ? branchName.trim() : null;

  const knownBalance =
    showFinancials &&
    typeof pendingBalance === "number" &&
    Number.isFinite(pendingBalance)
      ? pendingBalance
      : null;
  const hasPositiveDue = knownBalance !== null && knownBalance > 0;
  const resolvedExpiryValue = expiryValue?.trim() ? expiryValue.trim() : null;
  const resolvedLastVisit = lastVisit?.trim() ? lastVisit.trim() : null;
  const resolvedPhone = phone?.trim() ? phone.trim() : null;
  const canShowContact = showContactDetails ?? (canCall || canWhatsApp);

  const facts: ExpandableMemberFact[] = [];
  if (canShowContact && resolvedPhone) {
    facts.push({
      label: "Phone",
      value: resolvedPhone,
      tone: "default",
    });
  }
  if (resolvedExpiryValue) {
    facts.push({
      label: expiryLabel?.trim() || "Expires",
      value: resolvedExpiryValue,
      tone: expiryTone,
    });
  }
  if (resolvedLastVisit) {
    facts.push({
      label: "Last visit",
      value: resolvedLastVisit,
      tone: "default",
    });
  }
  if (knownBalance !== null) {
    facts.push({
      label: pendingBalanceLabel,
      value: `₹${knownBalance.toLocaleString("en-IN")}`,
      tone: knownBalance > 0 ? "warning" : "default",
    });
  }
  if (extraFacts && extraFacts.length > 0) {
    facts.push(...extraFacts);
  }

  const telHref = canCall ? formatTelHref(phone) : null;
  const whatsAppHref = canWhatsApp ? formatWhatsAppHref(phone) : null;
  const showCallAction = Boolean(canCall && (onCall || telHref));
  const showWhatsAppAction = Boolean(
    canWhatsApp && (onWhatsApp || whatsAppHref)
  );
  const showProfileAction = Boolean(
    canViewProfile && (onViewProfile || profileHref)
  );
  const hasActions = showCallAction || showWhatsAppAction || showProfileAction;

  const showCollapsedSummary =
    variant === "standard" && (Boolean(resolvedExpiryValue) || hasPositiveDue);

  function handleToggle() {
    const next = !isExpanded;
    if (!isControlled) {
      setUncontrolledExpanded(next);
    }
    onToggleExpand?.(next);
  }

  const factsGridCols =
    facts.length <= 1
      ? "grid-cols-1"
      : facts.length === 2
      ? "grid-cols-2"
      : "grid-cols-2 min-[360px]:grid-cols-3";

  const actionButtonBaseClass =
    "min-h-[44px] min-w-0 flex-1 inline-flex items-center justify-center gap-1.5 px-2 rounded-md border border-border bg-card hover:bg-hover text-[12px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const actionButtonClass = `${actionButtonBaseClass} text-foreground`;

  return (
    <article
      className={`min-w-0 overflow-hidden rounded-[10px] border border-border bg-card shadow-[var(--shadow-card)] ${className}`.trim()}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isExpanded}
        aria-controls={detailsId}
        aria-label={`${displayName}: ${statusMeta.label}. ${
          isExpanded ? "Collapse details" : "Expand details"
        }`}
        className="w-full p-2.5 text-left grid gap-1.5 rounded-[9px] bg-transparent hover:bg-hover text-foreground transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <div className="flex items-center gap-2 min-w-0">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarUrl}
              alt={displayName}
              className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
            />
          ) : (
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-full bg-accent text-accent-foreground border border-border font-bold text-[12px] inline-flex items-center justify-center shrink-0"
            >
              {initials}
            </span>
          )}

          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-bold text-foreground leading-[1.25] [overflow-wrap:anywhere]">
              {displayName}
            </div>
            {resolvedPlanName && (
              <div className="text-[12px] text-muted-foreground leading-snug mt-0.5 [overflow-wrap:anywhere]">
                {resolvedPlanName}
              </div>
            )}
            {resolvedBranchName && (
              <div className="text-[11px] text-muted-foreground leading-tight mt-0.5 [overflow-wrap:anywhere]">
                {resolvedBranchName}
              </div>
            )}
          </div>

          <span
            className={`shrink-0 px-2 py-1 rounded-[5px] border text-[11px] font-semibold leading-tight text-center max-w-[96px] ${badgeClass}`}
          >
            {statusMeta.label}
          </span>

          <ChevronRight
            aria-hidden="true"
            className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none ${
              isExpanded ? "rotate-90" : ""
            }`}
          />
        </div>

        {showCollapsedSummary && (
          <div className="pl-[44px] flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-muted-foreground leading-[1.3]">
            {resolvedExpiryValue && (
              <span>
                {expiryLabel?.trim() || "Expires"}{" "}
                <strong className="font-semibold text-card-foreground">
                  {resolvedExpiryValue}
                </strong>
              </span>
            )}
            {hasPositiveDue && knownBalance !== null && (
              <span>
                {resolvedExpiryValue ? "· " : ""}Due{" "}
                <strong className="font-semibold text-warning-foreground tabular-nums">
                  ₹{knownBalance.toLocaleString("en-IN")}
                </strong>
              </span>
            )}
          </div>
        )}
      </button>

      <div
        id={detailsId}
        inert={!isExpanded ? true : undefined}
        aria-hidden={!isExpanded}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
          isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="border-t border-divider p-2.5 grid gap-2">
            {facts.length > 0 && (
              <dl className={`grid ${factsGridCols} gap-2 px-0.5`}>
                {facts.map((fact) => (
                  <div key={fact.label} className="min-w-0">
                    <dt className="text-[11px] text-muted-foreground leading-tight">
                      {fact.label}
                    </dt>
                    <dd
                      className={`mt-0.5 text-[12.5px] font-semibold leading-snug [overflow-wrap:anywhere] tabular-nums ${
                        FACT_TONE_CLASSES[fact.tone ?? "default"]
                      }`}
                    >
                      {fact.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            {hasActions && (
              <div
                className={`flex items-center gap-1.5 ${
                  facts.length > 0 ? "border-t border-divider pt-2" : ""
                }`}
              >
                {showCallAction &&
                  (onCall ? (
                    <button
                      type="button"
                      onClick={onCall}
                      aria-label={`Call ${displayName}`}
                      className={actionButtonClass}
                    >
                      <Phone className="w-[15px] h-[15px] shrink-0" aria-hidden="true" />
                      <span>Call</span>
                    </button>
                  ) : (
                    <a
                      href={telHref!}
                      aria-label={`Call ${displayName}`}
                      className={actionButtonClass}
                    >
                      <Phone className="w-[15px] h-[15px] shrink-0" aria-hidden="true" />
                      <span>Call</span>
                    </a>
                  ))}

                {showWhatsAppAction &&
                  (onWhatsApp ? (
                    <button
                      type="button"
                      onClick={onWhatsApp}
                      aria-label={`WhatsApp ${displayName}`}
                      className={`${actionButtonBaseClass} text-success-foreground`}
                    >
                      <WhatsAppIcon
                        className="w-[15px] h-[15px] shrink-0"
                        aria-hidden="true"
                      />
                      <span>WhatsApp</span>
                    </button>
                  ) : (
                    <a
                      href={whatsAppHref!}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`WhatsApp ${displayName}`}
                      className={`${actionButtonBaseClass} text-success-foreground`}
                    >
                      <WhatsAppIcon
                        className="w-[15px] h-[15px] shrink-0"
                        aria-hidden="true"
                      />
                      <span>WhatsApp</span>
                    </a>
                  ))}

                {showProfileAction &&
                  (onViewProfile ? (
                    <button
                      type="button"
                      onClick={onViewProfile}
                      className={`${actionButtonClass} flex-[1.3]`}
                    >
                      <span>View profile</span>
                      <ChevronRight
                        className="w-[15px] h-[15px] shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <Link
                      href={profileHref!}
                      className={`${actionButtonClass} flex-[1.3]`}
                    >
                      <span>View profile</span>
                      <ChevronRight
                        className="w-[15px] h-[15px] shrink-0"
                        aria-hidden="true"
                      />
                    </Link>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
