"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import Image from "next/image";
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

export function SetupOnboardingModal({
  gymId,
  branchId,
  plansCount,
  membersCount,
  canManagePlans,
  canManageMembers,
  onOpenCreatePlan,
  onOpenAddMember,
}: SetupOnboardingModalProps) {
  const scopeKey = `${gymId}_${branchId || "all"}`;
  const completedStorageKey = `gymapra_setup_completed_${scopeKey}`;
  const dismissedSessionKey = `gymapra_setup_dismissed_${scopeKey}`;

  const shellActions = useShellActions();
  const [manualOpen, setManualOpen] = useState(false);
  const [localHelpTopic, setLocalHelpTopic] = useState<HelpTopic>(null);

  function openHelpGuide(topic: HelpTopic) {
    handleDismiss();
    if (shellActions) {
      shellActions.openHelpSupport(topic);
    } else {
      setLocalHelpTopic(topic || "plans");
    }
  }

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
  const completedSteps = (hasPlans ? 1 : 0) + (hasMembers ? 1 : 0);
  const progressPct = completedSteps * 50;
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

  const isSetupCompleted = bothCompleteNow || persistedCompleted;
  const canSeeSetup = canManagePlans || canManageMembers;
  const isOpen =
    canSeeSetup &&
    !isSetupCompleted &&
    (manualOpen || !dismissedInSession);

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
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        handleDismiss();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  // Highlight priority: Create Plans if plans === 0; otherwise Add Members
  const highlightPlans = !hasPlans;
  const highlightMembers = hasPlans && !hasMembers;

  return (
    <>
      {/* 1. Compact "Complete Setup" Reminder (only when incomplete & dismissed) */}
      {canSeeSetup && !isSetupCompleted && dismissedInSession && !isOpen && (
        <div className="flex justify-start">
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="w-full sm:w-auto inline-flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-card hover:bg-muted/50 border border-primary/50 shadow-xs transition-all cursor-pointer text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/12 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-foreground leading-tight">
                  Complete Setup ({progressPct}%)
                </div>
                <div className="text-[11px] text-muted-foreground leading-tight truncate mt-0.5">
                  {!hasPlans && !hasMembers
                    ? "Add a plan and a member"
                    : !hasPlans
                    ? "Add at least one membership plan"
                    : "Add your first member"}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </button>
        </div>
      )}

      {/* 2. Setup Popup Modal (Desktop centered, Mobile compact responsive) */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="setup-gym-title"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleDismiss();
          }}
        >
          <div className="relative bg-card text-card-foreground rounded-2xl sm:rounded-3xl max-w-2xl w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto shadow-2xl border border-border animate-in zoom-in-95 duration-150">
            {/* Blended Gym Background Header */}
            <div className="relative overflow-hidden p-4 sm:p-6 pb-3 sm:pb-4">
              <div className="pointer-events-none absolute inset-y-0 right-0 w-44 sm:w-80 select-none">
                <Image
                  src="/images/auth-gym-dumbbells.jpg"
                  alt=""
                  fill
                  sizes="(max-width: 640px) 180px, 320px"
                  className="object-cover object-center opacity-55 dark:opacity-50"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-card via-card/85 to-card/15" />
                <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-card to-transparent" />
              </div>

              <div className="relative z-10 flex items-center justify-between gap-3 mb-3 sm:mb-4">
                <GymApraLogo size="sm" />
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Close setup popup"
                  className="p-1.5 rounded-xl bg-card/80 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative z-10 max-w-md space-y-1.5">
                <h2
                  id="setup-gym-title"
                  className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground leading-tight"
                >
                  Set up <span className="text-primary">your gym</span>
                </h2>
                <p className="text-xs sm:text-sm text-muted-foreground leading-snug">
                  Complete these 2 steps to start managing memberships, payments and attendance.
                </p>
              </div>

              {/* Progress Indicator */}
              <div className="relative z-10 mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-foreground">
                    {completedSteps} of 2 steps complete
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {progressPct}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-muted overflow-hidden border border-border/50">
                  <div
                    className="h-full bg-primary transition-all duration-300 rounded-full"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Body Content */}
            <div className="px-4 sm:px-6 pb-4 sm:pb-6 space-y-3 sm:space-y-4">
              {/* Desktop Side-by-Side Cards */}
              <div className="hidden md:grid md:grid-cols-2 gap-3">
                {/* Step 1: Create Plans */}
                <div
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-all ${
                    hasPlans
                      ? "bg-emerald-500/[0.06] border-emerald-500/35"
                      : highlightPlans
                      ? "bg-primary/[0.06] border-primary/70 shadow-xs"
                      : "bg-card border-border"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                        hasPlans
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          : "bg-primary/15 text-primary border-primary/25"
                      }`}
                    >
                      {hasPlans ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <Layers className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-foreground">
                          1. Create Plans
                        </h3>
                        {hasPlans && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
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
                      className={`w-full h-10 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        hasPlans
                          ? "bg-muted hover:bg-muted/80 text-foreground border border-border"
                          : "bg-primary hover:opacity-95 text-primary-foreground shadow-xs"
                      }`}
                    >
                      <span>{hasPlans ? "Add Another Plan" : "Create Plans"}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Step 2: Add Members */}
                <div
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-all ${
                    hasMembers
                      ? "bg-emerald-500/[0.06] border-emerald-500/35"
                      : highlightMembers
                      ? "bg-primary/[0.06] border-primary/70 shadow-xs"
                      : "bg-card border-border"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                        hasMembers
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          : highlightMembers
                          ? "bg-primary/15 text-primary border-primary/25"
                          : "bg-muted text-muted-foreground border-border"
                      }`}
                    >
                      {hasMembers ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <Users className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-foreground">
                          2. Add Members
                        </h3>
                        {hasMembers && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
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
                      className={`w-full h-10 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        highlightMembers
                          ? "bg-primary hover:opacity-95 text-primary-foreground shadow-xs"
                          : "bg-muted hover:bg-muted/80 text-foreground border border-border"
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
                    className={`w-full p-3 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer ${
                      hasPlans
                        ? "bg-emerald-500/[0.06] border-emerald-500/35"
                        : highlightPlans
                        ? "bg-primary/[0.08] border-primary/70"
                        : "bg-card border-border"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                          hasPlans
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                            : "bg-primary/15 text-primary border-primary/25"
                        }`}
                      >
                        {hasPlans ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <Layers className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-foreground leading-tight">
                          1. Create Plans
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate mt-0.5">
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
                    className={`w-full p-3 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer ${
                      hasMembers
                        ? "bg-emerald-500/[0.06] border-emerald-500/35"
                        : highlightMembers
                        ? "bg-primary/[0.08] border-primary/70"
                        : "bg-card border-border"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                          hasMembers
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                            : highlightMembers
                            ? "bg-primary/15 text-primary border-primary/25"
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
                        <div className="text-sm font-bold text-foreground leading-tight">
                          2. Add Members
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate mt-0.5">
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
              <div className="rounded-2xl bg-muted/40 border border-border p-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-primary shrink-0" />
                    <div>
                      <div className="text-xs sm:text-sm font-bold text-foreground leading-tight">
                        Need help getting started?
                      </div>
                      <div className="hidden sm:block text-[11px] text-muted-foreground">
                        Step-by-step guides for plans, members, and bulk CSV import.
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => openHelpGuide("plans")}
                    className="px-2.5 py-2 rounded-xl bg-card hover:bg-muted border border-border text-xs font-semibold text-foreground flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-left"
                  >
                    <span className="truncate">How to create plans</span>
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openHelpGuide("members")}
                    className="px-2.5 py-2 rounded-xl bg-card hover:bg-muted border border-border text-xs font-semibold text-foreground flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-left"
                  >
                    <span className="truncate">How to add members</span>
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openHelpGuide("bulk-import")}
                    className="px-2.5 py-2 rounded-xl bg-card hover:bg-muted border border-border text-xs font-semibold text-foreground flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-left"
                  >
                    <span className="truncate">Bulk import members</span>
                    <FileSpreadsheet className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  </button>
                </div>

                <div className="pt-1">
                  <a
                    href={COMPANY_CONTACT.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-10 rounded-xl bg-primary hover:opacity-95 text-primary-foreground text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-opacity"
                  >
                    <WhatsAppIcon className="w-4 h-4 shrink-0" />
                    <span>Contact Support</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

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
            <h2 className="text-xs sm:text-sm font-bold text-foreground leading-tight">
              Help &amp; Support
            </h2>
            <p className="text-[11px] text-muted-foreground truncate">
              Guides for plans, member onboarding, and bulk import
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => openGuide("plans")}
            className="px-2.5 py-1.5 rounded-lg bg-muted/60 hover:bg-muted border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
          >
            How to create plans
          </button>
          <button
            type="button"
            onClick={() => openGuide("members")}
            className="px-2.5 py-1.5 rounded-lg bg-muted/60 hover:bg-muted border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
          >
            How to add members
          </button>
          <button
            type="button"
            onClick={() => openGuide("bulk-import")}
            className="px-2.5 py-1.5 rounded-lg bg-muted/60 hover:bg-muted border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
          >
            Bulk import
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
