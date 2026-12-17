"use client";

import { useState, useMemo, useSyncExternalStore, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  Edit2,
  Layers,
  Plus,
  RotateCcw,
  Tag,
} from "lucide-react";
import { CreatePlanModal } from "./create-plan-modal";
import { EditPlanModal, EditablePlan } from "./edit-plan-modal";
import { CreateOfferModal } from "./create-offer-modal";
import { EditOfferModal } from "./edit-offer-modal";
import { togglePlanAction } from "@/lib/actions/plans";
import { OfferItem } from "@/lib/validations/offers";
import { getTodayIST } from "@/lib/utils";

export interface PlanDetailItem {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  description?: string | null;
  durationDays: number;
  price: number;
  isActive: boolean;
  usageCount: number;
  activeSubscribersCount: number;
  createdAt: string;
}

export function getOffersStorageKey(gymId: string): string {
  return `gymapra_offers_${gymId}`;
}

export function loadStoredOffers(gymId: string): OfferItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(getOffersStorageKey(gymId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfferItem[]) : [];
  } catch {
    return [];
  }
}

const EMPTY_OFFERS_JSON = "[]";
const offerStoreListeners = new Set<() => void>();

export function subscribeStoredOffers(callback: () => void): () => void {
  offerStoreListeners.add(callback);
  const handleStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith("gymapra_offers_")) callback();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    offerStoreListeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function writeStoredOffers(gymId: string, updatedOffers: OfferItem[]): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        getOffersStorageKey(gymId),
        JSON.stringify(updatedOffers)
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  offerStoreListeners.forEach((cb) => cb());
}

export function useStoredOffers(gymId: string): OfferItem[] {
  const raw = useSyncExternalStore(
    subscribeStoredOffers,
    () => {
      if (typeof window === "undefined") return EMPTY_OFFERS_JSON;
      try {
        return (
          window.localStorage.getItem(getOffersStorageKey(gymId)) ||
          EMPTY_OFFERS_JSON
        );
      } catch {
        return EMPTY_OFFERS_JSON;
      }
    },
    () => EMPTY_OFFERS_JSON
  );

  return useMemo(() => {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as OfferItem[]) : [];
    } catch {
      return [];
    }
  }, [raw]);
}

interface PlansManagerClientProps {
  gymId: string;
  plans: PlanDetailItem[];
  branches: { id: string; name: string }[];
  canManagePlans: boolean;
  selectedBranchId?: string;
  isMultiBranch?: boolean;
  offers?: OfferItem[];
  onOffersChange?: (offers: OfferItem[]) => void;
}

const CHART_COLOR_VARS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-3)",
  "var(--chart-6)",
];

export function PlansManagerClient({
  gymId,
  plans,
  branches,
  canManagePlans,
  selectedBranchId,
  isMultiBranch = branches.length > 1,
  offers: controlledOffers,
  onOffersChange,
}: PlansManagerClientProps) {
  const router = useRouter();
  const [optimisticPlans, setOptimisticPlans] = useState<PlanDetailItem[] | null>(
    null
  );
  const [prevPlansProp, setPrevPlansProp] = useState(plans);
  if (plans !== prevPlansProp) {
    setPrevPlansProp(plans);
    setOptimisticPlans(null);
  }

  const effectivePlans = useMemo(() => {
    const source = optimisticPlans ?? plans;
    if (!selectedBranchId) return source;
    return source.filter((p) => p.branchId === selectedBranchId);
  }, [optimisticPlans, plans, selectedBranchId]);

  const activeAvailablePlans = useMemo(
    () => effectivePlans.filter((p) => p.isActive),
    [effectivePlans]
  );

  // Plan Modals State
  const [createPlanModalOpen, setCreatePlanModalOpen] = useState(false);
  const [editPlanModalOpen, setEditPlanModalOpen] = useState(false);
  const [selectedPlanToEdit, setSelectedPlanToEdit] =
    useState<EditablePlan | null>(null);

  // Offer Modals State
  const [createOfferModalOpen, setCreateOfferModalOpen] = useState(false);
  const [editOfferModalOpen, setEditOfferModalOpen] = useState(false);
  const [selectedOfferToEdit, setSelectedOfferToEdit] =
    useState<OfferItem | null>(null);

  // Offers State (browser-local only; never seeded with fictional offers)
  const storedOffers = useStoredOffers(gymId);
  const offers = controlledOffers ?? storedOffers;

  const [notification, setNotification] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  function persistOffers(updatedOffers: OfferItem[]) {
    writeStoredOffers(gymId, updatedOffers);
    onOffersChange?.(updatedOffers);
  }

  function showMessage(type: "success" | "error", text: string) {
    setNotification({ type, text });
    setTimeout(() => setNotification(null), 4000);
  }

  async function handleTogglePlanStatus(plan: PlanDetailItem) {
    if (!canManagePlans) return;
    const nextState = !plan.isActive;
    if (
      !nextState &&
      !confirm(
        `Archive plan "${plan.name}"? Archived plans are hidden from new enrollments while preserving historical contracts.`
      )
    ) {
      return;
    }

    setActionLoadingId(plan.id);

    try {
      const res = await togglePlanAction({
        gymId,
        planId: plan.id,
        isActive: nextState,
      });

      if (!res.success) {
        showMessage("error", res.error || "Failed to update plan status");
      } else {
        setOptimisticPlans(
          (optimisticPlans ?? plans).map((p) =>
            p.id === plan.id ? { ...p, isActive: nextState } : p
          )
        );
        showMessage(
          "success",
          `Plan "${plan.name}" is now ${nextState ? "Available" : "Archived"}.`
        );
        startTransition(() => {
          router.refresh();
        });
      }
    } catch (err: unknown) {
      showMessage(
        "error",
        err instanceof Error ? err.message : "Failed to toggle plan status"
      );
    } finally {
      setActionLoadingId(null);
    }
  }

  function handleCreateOfferSuccess(newOffer: OfferItem) {
    persistOffers([newOffer, ...offers]);
    showMessage("success", `Offer "${newOffer.title}" saved in this browser.`);
  }

  function handleUpdateOfferSuccess(updatedOffer: OfferItem) {
    persistOffers(
      offers.map((o) => (o.id === updatedOffer.id ? updatedOffer : o))
    );
    showMessage("success", `Offer "${updatedOffer.title}" updated.`);
  }

  function handleToggleOfferStatus(offerId: string, nextActive: boolean) {
    persistOffers(
      offers.map((o) =>
        o.id === offerId ? { ...o, isActive: nextActive } : o
      )
    );
    showMessage(
      "success",
      `Offer is now ${nextActive ? "Active" : "Archived"}.`
    );
  }

  function handleDeleteOffer(offerId: string) {
    persistOffers(offers.filter((o) => o.id !== offerId));
    showMessage("success", "Offer deleted.");
  }

  return (
    <div className="space-y-5 text-foreground">
      {notification && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-[var(--radius)] border text-xs font-semibold flex items-center justify-between gap-3 ${
            notification.type === "success"
              ? "bg-success-bg border-success-border text-success-foreground"
              : "bg-destructive-bg border-destructive-border text-destructive-foreground"
          }`}
        >
          <span>{notification.text}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="underline hover:opacity-80 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SECTION 1: Membership Plans */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold tracking-tight text-foreground">
              Membership plans
            </h2>
            <p className="text-xs text-muted-foreground">
              {effectivePlans.length === 1
                ? "1 plan configured"
                : `${effectivePlans.length} plans configured`}
            </p>
          </div>

          {canManagePlans && (
            <button
              type="button"
              onClick={() => setCreatePlanModalOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Create plan</span>
            </button>
          )}
        </div>

        {(() => {
          const planRowGridClass = canManagePlans
            ? "md:grid md:grid-cols-[minmax(0,1.8fr)_minmax(100px,0.7fr)_minmax(120px,0.85fr)_minmax(96px,0.65fr)_252px] md:items-center md:gap-3"
            : "md:grid md:grid-cols-[minmax(0,2fr)_minmax(110px,0.8fr)_minmax(130px,0.9fr)_minmax(100px,0.7fr)] md:items-center md:gap-3";

          return (
            <div className="rounded-[var(--radius)] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
              {effectivePlans.length === 0 ? (
                <div className="p-8 text-center space-y-1">
                  <h3 className="text-sm font-bold text-foreground">No plans yet</h3>
                  <p className="text-xs text-muted-foreground">
                    Create your first membership plan.
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Column Headings */}
                  <div
                    className={`hidden px-4 py-2.5 bg-muted border-b border-divider text-[11px] font-semibold uppercase tracking-wide text-muted-foreground ${planRowGridClass}`}
                  >
                    <span>Plan</span>
                    <span className="text-right">Price</span>
                    <span>Subscribers</span>
                    <span>Status</span>
                    {canManagePlans && (
                      <span className="text-right">Actions</span>
                    )}
                  </div>

                  <div className="divide-y divide-divider">
                    {effectivePlans.map((plan, idx) => {
                      const iconColor =
                        CHART_COLOR_VARS[idx % CHART_COLOR_VARS.length];
                      const isBusy = actionLoadingId === plan.id;

                      return (
                        <div
                          key={plan.id}
                          className={`p-3.5 md:px-4 md:py-3 grid grid-cols-1 items-center gap-2.5 ${planRowGridClass}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="w-9 h-9 rounded-lg bg-accent border border-border flex items-center justify-center shrink-0"
                              style={{ color: iconColor }}
                              aria-hidden="true"
                            >
                              <Layers className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <h3 className="text-sm font-bold text-foreground break-words">
                                {plan.name}
                              </h3>
                              <p className="text-xs text-muted-foreground truncate">
                                {plan.durationDays} days validity
                                {isMultiBranch && plan.branchName
                                  ? ` · ${plan.branchName}`
                                  : ""}
                              </p>
                            </div>
                          </div>

                          <div className="flex md:block items-center justify-between text-xs md:text-right min-w-0">
                            <span className="text-muted-foreground md:hidden text-[11px]">
                              Price
                            </span>
                            <span className="font-bold text-sm text-foreground tabular-nums">
                              ₹{plan.price.toLocaleString("en-IN")}
                            </span>
                          </div>

                          <div className="flex md:block items-center justify-between text-xs min-w-0">
                            <span className="text-muted-foreground md:hidden text-[11px]">
                              Subscribers
                            </span>
                            <span className="font-semibold text-foreground tabular-nums">
                              {plan.activeSubscribersCount}{" "}
                              <span className="text-muted-foreground font-normal">
                                current
                              </span>
                            </span>
                          </div>

                          <div className="flex md:block items-center justify-between text-xs min-w-0">
                            <span className="text-muted-foreground md:hidden text-[11px]">
                              Status
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border ${
                                plan.isActive
                                  ? "bg-success-bg text-success-foreground border-success-border"
                                  : "bg-muted text-muted-foreground border-border"
                              }`}
                            >
                              {plan.isActive ? "Available" : "Archived"}
                            </span>
                          </div>

                          {canManagePlans && (
                            <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 md:pt-0 md:grid md:grid-cols-3 md:gap-1.5 w-full">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setSelectedPlanToEdit({
                                    id: plan.id,
                                    branchId: plan.branchId,
                                    branchName: plan.branchName,
                                    name: plan.name,
                                    description: plan.description || undefined,
                                    durationDays: plan.durationDays,
                                    price: plan.price,
                                    isActive: plan.isActive,
                                    usageCount: plan.usageCount,
                                  });
                                  setEditPlanModalOpen(true);
                                }}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Edit2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Edit</span>
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleTogglePlanStatus(plan)}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {plan.isActive ? (
                                  <>
                                    <Archive className="w-3.5 h-3.5 shrink-0" />
                                    <span>Archive</span>
                                  </>
                                ) : (
                                  <>
                                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                    <span>Restore</span>
                                  </>
                                )}
                              </button>

                              <span
                                aria-hidden="true"
                                className="hidden md:block"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </section>

      {/* SECTION 2: Offers & Promotions */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold tracking-tight text-foreground">
              Offers & promotions
            </h2>
            <p className="text-xs text-muted-foreground">
              Promotional references saved in this browser until shared offer persistence is added; billing &amp; negotiated fees remain manual.
            </p>
          </div>

          {canManagePlans && (
            <button
              type="button"
              disabled={activeAvailablePlans.length === 0}
              title={
                activeAvailablePlans.length === 0
                  ? "Create an available plan first"
                  : undefined
              }
              onClick={() => setCreateOfferModalOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Create offer</span>
            </button>
          )}
        </div>

        {offers.length === 0 ? (
          <div className="rounded-[var(--radius)] border border-border bg-card p-6 text-center shadow-[var(--shadow-card)] space-y-1">
            <h3 className="text-sm font-bold text-foreground">No offers yet</h3>
            <p className="text-xs text-muted-foreground">
              Create a promotion for an available plan when needed.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {offers
              .filter(
                (offer) =>
                  !selectedBranchId ||
                  !offer.applicableBranchIds ||
                  offer.applicableBranchIds.length === 0 ||
                  offer.applicableBranchIds.includes(selectedBranchId)
              )
              .map((offer) => {
              const todayIST = getTodayIST();
              const isExpiredByDate = Boolean(offer.validUntil && todayIST > offer.validUntil);
              const isScheduledFuture = Boolean(offer.validFrom && todayIST < offer.validFrom);
              const applicableStr =
                offer.applicablePlanNames &&
                offer.applicablePlanNames.length > 0
                  ? offer.applicablePlanNames.join(", ")
                  : "All plans";
              const branchStr =
                offer.applicableBranchNames &&
                offer.applicableBranchNames.length > 0
                  ? offer.applicableBranchNames.join(", ")
                  : null;
              const validityStr = offer.validUntil
                ? `${offer.validFrom ? `${new Date(offer.validFrom).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ` : "Valid until "}${new Date(offer.validUntil).toLocaleDateString(
                    "en-IN",
                    {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }
                  )}`
                : offer.validFrom
                  ? `Starts ${new Date(offer.validFrom).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
                  : "No end date";

              return (
                <article
                  key={offer.id}
                  className="rounded-[var(--radius)] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                          <Tag className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-foreground break-words">
                            {offer.title}
                          </h3>
                          <p className="text-xs text-muted-foreground truncate">
                            {applicableStr}
                            {branchStr ? ` · ${branchStr}` : ""}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border shrink-0 ${
                          !offer.isActive
                            ? "bg-muted text-muted-foreground border-border"
                            : isExpiredByDate
                              ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                              : isScheduledFuture
                                ? "bg-info-bg text-info-foreground border-info-border"
                                : "bg-success-bg text-success-foreground border-success-border"
                        }`}
                      >
                        {!offer.isActive
                          ? "Archived"
                          : isExpiredByDate
                            ? "Expired"
                            : isScheduledFuture
                              ? "Scheduled"
                              : "Active"}
                      </span>
                    </div>

                    <div className="text-xl font-bold text-success-foreground tabular-nums">
                      {offer.discountType === "percentage"
                        ? `${offer.discountValue}% off`
                        : `₹${offer.discountValue.toLocaleString("en-IN")} off`}
                    </div>

                    <p className="text-xs text-muted-foreground">
                      {validityStr}
                      {offer.usageLimit
                        ? ` · Limit ${offer.usageLimit}`
                        : ""}
                    </p>
                  </div>

                  {canManagePlans && (
                    <div className="pt-2.5 border-t border-divider flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOfferToEdit(offer);
                          setEditOfferModalOpen(true);
                        }}
                        className="min-h-[36px] px-3 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleToggleOfferStatus(offer.id, !offer.isActive)
                        }
                        className="min-h-[36px] px-3 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {offer.isActive ? (
                          <>
                            <Archive className="w-3.5 h-3.5 shrink-0" />
                            <span>Archive</span>
                          </>
                        ) : (
                          <>
                            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                            <span>Restore</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Plan Modals */}
      <CreatePlanModal
        gymId={gymId}
        branches={branches}
        defaultBranchId={selectedBranchId}
        isOpen={createPlanModalOpen}
        onClose={() => setCreatePlanModalOpen(false)}
        onSuccess={(newPlan) => {
          setCreatePlanModalOpen(false);
          showMessage(
            "success",
            `Plan "${newPlan.name}" created successfully.`
          );
          startTransition(() => {
            router.refresh();
          });
        }}
      />

      <EditPlanModal
        gymId={gymId}
        branches={branches}
        plan={selectedPlanToEdit}
        isOpen={editPlanModalOpen}
        onClose={() => {
          setEditPlanModalOpen(false);
          setSelectedPlanToEdit(null);
        }}
        onSuccess={(res) => {
          setEditPlanModalOpen(false);
          setSelectedPlanToEdit(null);
          showMessage(
            "success",
            res.versioned
              ? `Plan "${res.name}" updated cleanly (historical contracts keep prior terms).`
              : `Plan "${res.name}" updated successfully.`
          );
          startTransition(() => {
            router.refresh();
          });
        }}
      />

      {/* Offer Modals */}
      <CreateOfferModal
        gymId={gymId}
        availablePlans={activeAvailablePlans.map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
        }))}
        availableBranches={branches}
        isOpen={createOfferModalOpen}
        onClose={() => setCreateOfferModalOpen(false)}
        onSuccess={handleCreateOfferSuccess}
      />

      <EditOfferModal
        gymId={gymId}
        offer={selectedOfferToEdit}
        availablePlans={effectivePlans.map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
        }))}
        availableBranches={branches}
        isOpen={editOfferModalOpen}
        onClose={() => {
          setEditOfferModalOpen(false);
          setSelectedOfferToEdit(null);
        }}
        onUpdate={handleUpdateOfferSuccess}
        onToggleStatus={handleToggleOfferStatus}
        onDelete={handleDeleteOffer}
      />
    </div>
  );
}
