"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Layers,
  Users,
  CheckCircle2,
  ChevronRight,
  ArrowRight,
  BookOpen,
  FileSpreadsheet,
  HelpCircle,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { GymApraLogo } from "@/components/ui/gymapra-logo";
import { COMPANY_CONTACT } from "@/lib/config/company";
import { useShellActions, HelpTopic } from "@/components/layout/shell-context";
import { HelpSupportModal } from "@/components/layout/help-support-modal";

interface SetupOnboardingModalProps {
  gymId: string;
  branchId: string;
  plansCount: number;
  membersCount: number;
  canManagePlans: boolean;
  canManageMembers: boolean;
  onOpenCreatePlan: () => void;
  onOpenAddMember: () => void;
  manualOpen?: boolean;
  onManualOpenChange?: (open: boolean) => void;
}

let onboardingListeners: Array<() => void> = [];
function subscribeOnboardingStorage(listener: () => void) {
  onboardingListeners.push(listener);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", listener);
  }
  return () => {
    onboardingListeners = onboardingListeners.filter((l) => l !== listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", listener);
    }
  };
}
function emitOnboardingStorageChange() {
  onboardingListeners.forEach((l) => l());
}

function readLocalFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function readSessionFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function getSetupScopeKey(gymId: string, branchId: string): string {
  return `${gymId}_${branchId || "all"}`;
}

export function useSetupCompletionState(
  gymId: string,
  branchId: string,
  plansCount: number,
  membersCount: number
) {
  const scopeKey = getSetupScopeKey(gymId, branchId);
  const completedStorageKey = `gymapra_setup_completed_${scopeKey}`;
  const dismissedSessionKey = `gymapra_setup_dismissed_${scopeKey}`;

  const persistedCompleted = useSyncExternalStore(
    subscribeOnboardingStorage,
    () => readLocalFlag(completedStorageKey),
    () => false
  );
  const dismissedInSession = useSyncExternalStore(
    subscribeOnboardingStorage,
    () => readSessionFlag(dismissedSessionKey),
    () => false
  );

  const hasPlans = plansCount >= 1;
  const hasMembers = membersCount >= 1;
  const bothCompleteNow = hasPlans && hasMembers;

  // Persist completion permanently on this client scope once both steps succeed
  useEffect(() => {
    if (bothCompleteNow && typeof window !== "undefined") {
      try {
        if (localStorage.getItem(completedStorageKey) !== "1") {
          localStorage.setItem(completedStorageKey, "1");
          emitOnboardingStorageChange();
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [bothCompleteNow, completedStorageKey]);

  return {
    scopeKey,
    completedStorageKey,
    dismissedSessionKey,
    hasPlans,
    hasMembers,
    bothCompleteNow,
    dismissedInSession,
    isSetupCompleted: bothCompleteNow || persistedCompleted,
  };
}

export function dismissSetupForSession(dismissedSessionKey: string) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(dismissedSessionKey, "1");
    emitOnboardingStorageChange();
  } catch {
    // ignore storage errors
  }
}

export function SetupOnboardingModal({
  gymId,
  branchId,
  plansCount,
  membersCount,
  canManagePlans,
  canManageMembers,
  onOpenCreatePlan,
  onOpenAddMember,
  manualOpen: controlledManualOpen,
  onManualOpenChange,
}: SetupOnboardingModalProps) {
  const shellActions = useShellActions();
  const [uncontrolledManualOpen, setUncontrolledManualOpen] = useState(false);
  const [delayedScopeKey, setDelayedScopeKey] = useState<string | null>(null);
  const [localHelpTopic, setLocalHelpTopic] = useState<HelpTopic>(null);

  const isControlled = controlledManualOpen !== undefined;
  const manualOpen = isControlled ? controlledManualOpen : uncontrolledManualOpen;

  const setManualOpen = (next: boolean) => {
    if (!isControlled) {
      setUncontrolledManualOpen(next);
    }
    onManualOpenChange?.(next);
  };

  function openHelpGuide(topic: HelpTopic) {
    handleDismiss();
    if (shellActions) {
      shellActions.openHelpSupport(topic);
    } else {
      setLocalHelpTopic(topic || "plans");
    }
  }

  const {
    scopeKey,
    dismissedSessionKey,
    hasPlans,
    hasMembers,
    dismissedInSession,
    isSetupCompleted,
  } = useSetupCompletionState(gymId, branchId, plansCount, membersCount);

  const completedSteps = (hasPlans ? 1 : 0) + (hasMembers ? 1 : 0);
  const progressPct = completedSteps * 50;

  const canSeeSetup = canManagePlans || canManageMembers;
  const canAutoShow = canSeeSetup && !isSetupCompleted && !dismissedInSession;
  const autoDelayElapsed = delayedScopeKey === scopeKey;

  // Delay automatic popup by ~3 seconds after dashboard mount without blocking initial render
  useEffect(() => {
    if (!canAutoShow || autoDelayElapsed) return;
    const timer = window.setTimeout(() => {
      setDelayedScopeKey(scopeKey);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [canAutoShow, autoDelayElapsed, scopeKey]);

  const isOpen =
    canSeeSetup &&
    !isSetupCompleted &&
    (manualOpen || (autoDelayElapsed && !dismissedInSession));

  function handleDismiss() {
    setManualOpen(false);
    try {
      sessionStorage.setItem(dismissedSessionKey, "1");
      emitOnboardingStorageChange();
    } catch {
      // ignore storage errors
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        handleDismiss();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const isMounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  // Highlight priority: Create Plans if plans === 0; otherwise Add Members
  const highlightPlans = !hasPlans;
  const highlightMembers = hasPlans && !hasMembers;

  const modalContent =
    isOpen && isMounted ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-gym-title"
        className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-5 animate-in fade-in duration-150 motion-reduce:animate-none"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleDismiss();
        }}
      >
        <div className="relative w-full md:max-w-[580px] max-h-[90dvh] md:max-h-[calc(100dvh-40px)] bg-card text-foreground border-t border-border md:border md:border-border/90 rounded-t-[20px] md:rounded-[14px] shadow-[var(--shadow-popover)] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 md:slide-in-from-bottom-0 md:zoom-in-[0.98] duration-150 motion-reduce:animate-none">
          {/* Mobile bottom-sheet handle indicator */}
          <div
            aria-hidden="true"
            className="md:hidden w-9 h-1 rounded-full bg-border-strong/70 mx-auto mt-2 mb-0.5 shrink-0"
          />

          {/* Shared compact header */}
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5 md:py-3.5 border-b border-border/80 bg-card shrink-0">
            <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
              <div className="w-8 h-8 md:w-9 md:h-9 rounded-[10px] bg-accent border border-border/80 flex items-center justify-center shrink-0">
                <GymApraLogo variant="symbol" size="sm" />
              </div>
              <div className="min-w-0">
                <h2
                  id="setup-gym-title"
                  className="text-base sm:text-lg font-semibold tracking-tight text-foreground truncate"
                >
                  Set up <span className="text-primary">your gym</span>
                </h2>
                <p className="text-sm font-normal text-muted-foreground truncate mt-0.5">
                  GymApra quick onboarding checklist
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Close setup popup"
              className="min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] md:h-[34px] md:w-[34px] -mr-1.5 md:-mr-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="w-4 h-4" strokeWidth={2.25} aria-hidden="true" />
            </button>
          </div>

          {/* Scrollable content body */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 space-y-3.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent]">
            {/* Intro + Progress Card */}
            <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2.5">
              <p className="text-xs md:text-sm text-muted-foreground leading-relaxed">
                Complete these 2 steps to start managing memberships, payments and attendance.
              </p>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-foreground">
                    {completedSteps} of 2 steps complete
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {progressPct}%
                  </span>
                </div>
                <div className="w-full h-2 md:h-1.5 rounded-full bg-muted overflow-hidden border border-border/80">
                  <div
                    className="h-full bg-primary transition-all duration-300 rounded-full"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Desktop Side-by-Side Cards */}
            <div className="hidden md:grid md:grid-cols-2 gap-3">
              {/* Step 1: Create Plans */}
              <div
                className={`p-3.5 rounded-[11px] border bg-card-elevated flex flex-col justify-between gap-3 transition-colors ${
                  hasPlans
                    ? "border-success-border"
                    : highlightPlans
                    ? "border-primary/60"
                    : "border-border"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 border ${
                      hasPlans
                        ? "bg-success-bg text-success-foreground border-success-border"
                        : "bg-accent text-accent-foreground border-primary/25"
                    }`}
                  >
                    {hasPlans ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Layers className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-foreground leading-tight">
                        1. Create Plans
                      </h3>
                      {hasPlans && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-success-bg text-success-foreground border border-success-border">
                          Done
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 leading-snug">
                      {hasPlans
                        ? `${plansCount} active plan${plansCount === 1 ? "" : "s"} created.`
                        : "Add at least one membership plan for your gym."}
                    </p>
                  </div>
                </div>

                {canManagePlans && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualOpen(false);
                      onOpenCreatePlan();
                    }}
                    className={`w-full h-10 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      hasPlans
                        ? "bg-card hover:bg-hover text-foreground border border-border"
                        : "bg-primary hover:bg-primary-hover text-primary-foreground shadow-xs"
                    }`}
                  >
                    <span>{hasPlans ? "Add Another Plan" : "Create Plans"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Step 2: Add Members */}
              <div
                className={`p-3.5 rounded-[11px] border bg-card-elevated flex flex-col justify-between gap-3 transition-colors ${
                  hasMembers
                    ? "border-success-border"
                    : highlightMembers
                    ? "border-primary/60"
                    : "border-border"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 border ${
                      hasMembers
                        ? "bg-success-bg text-success-foreground border-success-border"
                        : highlightMembers
                        ? "bg-accent text-accent-foreground border-primary/25"
                        : "bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    {hasMembers ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Users className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-foreground leading-tight">
                        2. Add Members
                      </h3>
                      {hasMembers && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-success-bg text-success-foreground border border-success-border">
                          Done
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 leading-snug">
                      {hasMembers
                        ? `${membersCount} member${membersCount === 1 ? "" : "s"} registered.`
                        : "Add your first member to start using GymApra."}
                    </p>
                  </div>
                </div>

                {canManageMembers && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualOpen(false);
                      onOpenAddMember();
                    }}
                    className={`w-full h-10 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      highlightMembers
                        ? "bg-primary hover:bg-primary-hover text-primary-foreground shadow-xs"
                        : "bg-card hover:bg-hover text-foreground border border-border"
                    }`}
                  >
                    <span>{hasMembers ? "Add Another Member" : "Add Members"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Mobile Stacked Step Rows */}
            <div className="md:hidden space-y-2">
              {canManagePlans && (
                <button
                  type="button"
                  onClick={() => {
                    setManualOpen(false);
                    onOpenCreatePlan();
                  }}
                  className={`w-full min-h-[56px] p-3 rounded-[11px] border bg-card-elevated hover:bg-hover flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                    hasPlans
                      ? "border-success-border"
                      : highlightPlans
                      ? "border-primary/60"
                      : "border-border"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0 border ${
                        hasPlans
                          ? "bg-success-bg text-success-foreground border-success-border"
                          : "bg-accent text-accent-foreground border-primary/25"
                      }`}
                    >
                      {hasPlans ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Layers className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground leading-tight">
                        1. Create Plans
                      </div>
                      <div className="text-xs text-muted-foreground truncate mt-0.5">
                        {hasPlans
                          ? `${plansCount} plan${plansCount === 1 ? "" : "s"} active`
                          : "Add a membership plan"}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              )}

              {canManageMembers && (
                <button
                  type="button"
                  onClick={() => {
                    setManualOpen(false);
                    onOpenAddMember();
                  }}
                  className={`w-full min-h-[56px] p-3 rounded-[11px] border bg-card-elevated hover:bg-hover flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                    hasMembers
                      ? "border-success-border"
                      : highlightMembers
                      ? "border-primary/60"
                      : "border-border"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0 border ${
                        hasMembers
                          ? "bg-success-bg text-success-foreground border-success-border"
                          : highlightMembers
                          ? "bg-accent text-accent-foreground border-primary/25"
                          : "bg-muted text-muted-foreground border-border"
                      }`}
                    >
                      {hasMembers ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Users className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground leading-tight">
                        2. Add Members
                      </div>
                      <div className="text-xs text-muted-foreground truncate mt-0.5">
                        {hasMembers
                          ? `${membersCount} member${membersCount === 1 ? "" : "s"} added`
                          : "Add your first member"}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              )}
            </div>

            {/* Help & Support Section inside Popup */}
            <div className="rounded-[11px] bg-card-elevated border border-border p-3.5 space-y-2.5">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-foreground leading-tight">
                    Need help getting started?
                  </div>
                  <div className="hidden sm:block text-xs text-muted-foreground">
                    Step-by-step guides for plans, members, and Quick Migration.
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => openHelpGuide("plans")}
                  className="min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-[10px] bg-card hover:bg-hover border border-border text-xs font-semibold text-foreground flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-left"
                >
                  <span className="truncate">How to create plans</span>
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => openHelpGuide("members")}
                  className="min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-[10px] bg-card hover:bg-hover border border-border text-xs font-semibold text-foreground flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-left"
                >
                  <span className="truncate">How to add members</span>
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => openHelpGuide("bulk-import")}
                  className="min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-[10px] bg-card hover:bg-hover border border-border text-xs font-semibold text-foreground flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-left"
                >
                  <span className="truncate">Quick Migration</span>
                  <FileSpreadsheet className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                </button>
              </div>
            </div>
          </div>

          {/* Sticky safe-area tinted footer */}
          <div className="shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={handleDismiss}
              className="h-11 md:h-10 px-4 rounded-[10px] border border-border bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer"
            >
              Close
            </button>
            <a
              href={COMPANY_CONTACT.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-11 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
            >
              <WhatsAppIcon className="w-4 h-4 shrink-0" />
              <span>Contact Support</span>
            </a>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <>
      {modalContent ? createPortal(modalContent, document.body) : null}

      {!shellActions && (
        <HelpSupportModal
          open={localHelpTopic !== null}
          onClose={() => setLocalHelpTopic(null)}
          gymId={gymId}
          initialTopic={localHelpTopic}
          canManageMembers={canManageMembers}
        />
      )}
    </>
  );
}

/**
 * Compact Help & Support footer section that stays accessible on Dashboard
 * even after onboarding setup is completed.
 */
export function DashboardHelpSupportBar({ gymId }: { gymId: string }) {
  const shellActions = useShellActions();
  const [localTopic, setLocalTopic] = useState<HelpTopic>(null);

  function openGuide(topic: HelpTopic) {
    if (shellActions) {
      shellActions.openHelpSupport(topic);
    } else {
      setLocalTopic(topic || "plans");
    }
  }

  return (
    <>
      <section
        aria-label="Help and support"
        className="bg-card border border-border rounded-2xl p-3.5 sm:p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <HelpCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground leading-tight">
              Help &amp; Support
            </h2>
            <p className="text-xs text-muted-foreground truncate">
              Guides for plans, member onboarding, and Quick Migration
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => openGuide("plans")}
            className="px-2.5 py-1.5 rounded-lg bg-muted hover:bg-hover border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
          >
            How to create plans
          </button>
          <button
            type="button"
            onClick={() => openGuide("members")}
            className="px-2.5 py-1.5 rounded-lg bg-muted hover:bg-hover border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
          >
            How to add members
          </button>
          <button
            type="button"
            onClick={() => openGuide("bulk-import")}
            className="px-2.5 py-1.5 rounded-lg bg-muted hover:bg-hover border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
          >
            Quick Migration
          </button>
          <a
            href={COMPANY_CONTACT.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-95 transition-opacity"
          >
            <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Contact Support</span>
          </a>
        </div>
      </section>

      {!shellActions && (
        <HelpSupportModal
          open={localTopic !== null}
          onClose={() => setLocalTopic(null)}
          gymId={gymId}
          initialTopic={localTopic}
        />
      )}
    </>
  );
}
