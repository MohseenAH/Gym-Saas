"use client";

import { useState, useMemo, useRef, useEffect, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  Edit2,
  Layers,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";
import { CreatePlanModal } from "./create-plan-modal";
import { EditPlanModal, EditablePlan } from "./edit-plan-modal";
import { CreateOfferModal } from "./create-offer-modal";
import { EditOfferModal } from "./edit-offer-modal";
import { togglePlanAction } from "@/lib/actions/plans";
import { saveOfferAction } from "@/lib/actions/offers";
import { OfferItem } from "@/lib/validations/offers";
import { formatDisplayDate } from "@/lib/member-form-utils";
import { getTodayIST } from "@/lib/utils";
import { OFFERS_ENABLED } from "@/lib/navigation/app-nav";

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

interface PlansManagerClientProps {
  gymId: string;
  plans: PlanDetailItem[];
  branches: { id: string; name: string }[];
  canManagePlans: boolean;
  selectedBranchId?: string;
  isMultiBranch?: boolean;
  offers?: OfferItem[];
  canManageOffers?: boolean;
  offersUnavailable?: boolean;
  expiringByPlan?: Record<string, number>;
  hideHeaderActions?: boolean;
  externalCreatePlanOpen?: boolean;
  onExternalCreatePlanClose?: () => void;
  externalCreateOfferOpen?: boolean;
  onExternalCreateOfferClose?: () => void;
}

type CatalogStatusFilter = "all" | "active" | "scheduled" | "expired" | "archived";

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
  offers = [],
  canManageOffers = false,
  offersUnavailable = false,
  expiringByPlan,
  hideHeaderActions = false,
  externalCreatePlanOpen,
  onExternalCreatePlanClose,
  externalCreateOfferOpen,
  onExternalCreateOfferClose,
}: PlansManagerClientProps) {
  const router = useRouter();
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);
  const [optimisticPlans, setOptimisticPlans] = useState<PlanDetailItem[] | null>(
    null
  );
  const [prevPlansProp, setPrevPlansProp] = useState(plans);
  if (plans !== prevPlansProp) {
    setPrevPlansProp(plans);
    setOptimisticPlans(null);
  }

  // Search & Filters state
  const [catalogSearch, setCatalogSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<CatalogStatusFilter>("all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    if (!filtersOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        filterPopoverRef.current &&
        !filterPopoverRef.current.contains(e.target as Node)
      ) {
        setFiltersOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setFiltersOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filtersOpen]);

  const effectivePlans = useMemo(() => {
    const source = optimisticPlans ?? plans;
    if (!selectedBranchId) return source;
    return source.filter((p) => p.branchId === selectedBranchId);
  }, [optimisticPlans, plans, selectedBranchId]);

  const activeAvailablePlans = useMemo(
    () => effectivePlans.filter((p) => p.isActive),
    [effectivePlans]
  );

  const todayIST = getTodayIST();

  const branchScopedOffers = useMemo(
    () =>
      offers.filter(
        (offer) =>
          !selectedBranchId ||
          !offer.applicableBranchIds ||
          offer.applicableBranchIds.length === 0 ||
          offer.applicableBranchIds.includes(selectedBranchId)
      ),
    [offers, selectedBranchId]
  );

  const filteredPlans = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return effectivePlans.filter((plan) => {
      if (
        !selectedBranchId &&
        branchFilter !== "all" &&
        plan.branchId !== branchFilter
      ) {
        return false;
      }
      if (statusFilter === "active" && !plan.isActive) return false;
      if (statusFilter === "archived" && plan.isActive) return false;
      if (statusFilter === "scheduled" || statusFilter === "expired") return false;
      if (q) {
        const hay = `${plan.name} ${plan.description || ""} ${plan.branchName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [effectivePlans, selectedBranchId, branchFilter, statusFilter, catalogSearch]);

  const filteredOffers = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return branchScopedOffers.filter((offer) => {
      if (
        !selectedBranchId &&
        branchFilter !== "all" &&
        offer.applicableBranchIds?.length &&
        !offer.applicableBranchIds.includes(branchFilter)
      ) {
        return false;
      }
      const isExpiredByDate = Boolean(offer.validUntil && todayIST > offer.validUntil);
      const isScheduledFuture = Boolean(offer.validFrom && todayIST < offer.validFrom);
      const derivedStatus: CatalogStatusFilter = !offer.isActive
        ? "archived"
        : isExpiredByDate
          ? "expired"
          : isScheduledFuture
            ? "scheduled"
            : "active";

      if (statusFilter !== "all" && derivedStatus !== statusFilter) return false;

      if (q) {
        const planNames = (offer.applicablePlanNames || []).join(" ");
        const branchNames = (offer.applicableBranchNames || []).join(" ");
        const hay = `${offer.title} ${planNames} ${branchNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [branchScopedOffers, selectedBranchId, branchFilter, statusFilter, catalogSearch, todayIST]);

  const offerStatusCounts = useMemo(() => {
    let active = 0;
    let scheduled = 0;
    let expired = 0;
    let archived = 0;
    branchScopedOffers.forEach((offer) => {
      if (!offer.isActive) archived++;
      else if (offer.validUntil && todayIST > offer.validUntil) expired++;
      else if (offer.validFrom && todayIST < offer.validFrom) scheduled++;
      else active++;
    });
    return { active, scheduled, expired, archived };
  }, [branchScopedOffers, todayIST]);

  const offerSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (offerStatusCounts.active > 0) parts.push(`${offerStatusCounts.active} active`);
    if (offerStatusCounts.scheduled > 0)
      parts.push(`${offerStatusCounts.scheduled} scheduled`);
    if (offerStatusCounts.expired > 0) parts.push(`${offerStatusCounts.expired} expired`);
    if (offerStatusCounts.archived > 0)
      parts.push(`${offerStatusCounts.archived} archived`);
    return parts.length > 0 ? parts.join(" · ") : "0 active";
  }, [offerStatusCounts]);

  const hasActiveFilter =
    statusFilter !== "all" || (!selectedBranchId && branchFilter !== "all");

  // Plan Modals State
  const [localCreatePlanOpen, setLocalCreatePlanOpen] = useState(false);
  const createPlanModalOpen = externalCreatePlanOpen ?? localCreatePlanOpen;
  const closeCreatePlanModal = () => {
    setLocalCreatePlanOpen(false);
    onExternalCreatePlanClose?.();
  };

  const [editPlanModalOpen, setEditPlanModalOpen] = useState(false);
  const [selectedPlanToEdit, setSelectedPlanToEdit] =
    useState<EditablePlan | null>(null);

  // Offer Modals State
  const [localCreateOfferOpen, setLocalCreateOfferOpen] = useState(false);
  const createOfferModalOpen = externalCreateOfferOpen ?? localCreateOfferOpen;
  const closeCreateOfferModal = () => {
    setLocalCreateOfferOpen(false);
    onExternalCreateOfferClose?.();
  };

  const [editOfferModalOpen, setEditOfferModalOpen] = useState(false);
  const [selectedOfferToEdit, setSelectedOfferToEdit] =
    useState<OfferItem | null>(null);

  const [notification, setNotification] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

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

  function offerSaved() {
    router.refresh();
    showMessage("success", "Offer saved.");
  }

  async function handleToggleOfferStatus(id: string, isActive: boolean) {
    try {
      const result = await saveOfferAction("toggle", { gymId, id, isActive });
      if (result.success) offerSaved();
      else showMessage("error", result.error || "Could not update offer.");
      return result.success;
    } catch {
      showMessage("error", "Could not confirm offer status. Reload before retrying.");
      return false;
    }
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

      {/* SEARCH + FILTERS ROW */}
      <div className="space-y-2">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Search plans and offers"
              aria-label="Search plans and offers"
              className="w-full min-h-[40px] pl-9 pr-8 text-xs sm:text-sm bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
            />
            {catalogSearch && (
              <button
                type="button"
                onClick={() => setCatalogSearch("")}
                aria-label="Clear plans and offers search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div ref={filterPopoverRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              aria-expanded={filtersOpen}
              aria-haspopup="true"
              className={`min-h-[40px] px-3 sm:px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                hasActiveFilter
                  ? "border-primary bg-card-elevated text-foreground ring-1 ring-inset ring-primary/30"
                  : "border-border bg-card hover:bg-hover text-foreground"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Filters</span>
              {hasActiveFilter && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>

            {filtersOpen && (
              <div
                role="dialog"
                aria-label="Filter plans and offers"
                className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover text-popover-foreground shadow-[var(--shadow-popover)] p-3.5 space-y-3 z-30"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="catalog-status-filter"
                    className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    Status
                  </label>
                  <select
                    id="catalog-status-filter"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as CatalogStatusFilter)
                    }
                    aria-label="Status"
                    className="w-full h-[38px] px-3 rounded-[10px] border border-input bg-input-bg text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    <option value="all" className="bg-popover text-popover-foreground">All statuses</option>
                    <option value="active" className="bg-popover text-popover-foreground">Active</option>
                    <option value="scheduled" className="bg-popover text-popover-foreground">Scheduled (offers)</option>
                    <option value="expired" className="bg-popover text-popover-foreground">Expired (offers)</option>
                    <option value="archived" className="bg-popover text-popover-foreground">Archived</option>
                  </select>
                </div>

                {isMultiBranch && !selectedBranchId && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="catalog-branch-filter"
                      className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Branch
                    </label>
                    <select
                      id="catalog-branch-filter"
                      value={branchFilter}
                      onChange={(e) => setBranchFilter(e.target.value)}
                      aria-label="Branch"
                      className="w-full h-[38px] px-3 rounded-[10px] border border-input bg-input-bg text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                    >
                      <option value="all" className="bg-popover text-popover-foreground">All branches</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="pt-1 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!hasActiveFilter}
                    onClick={() => {
                      setStatusFilter("all");
                      setBranchFilter("all");
                    }}
                    className="text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(false)}
                    className="min-h-[32px] px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {(hasActiveFilter || catalogSearch.trim()) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {statusFilter !== "all" && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted border border-border text-foreground font-semibold capitalize">
                <span>{statusFilter}</span>
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  aria-label="Clear status filter"
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {!selectedBranchId && branchFilter !== "all" && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted border border-border text-foreground font-semibold">
                <span>
                  {branches.find((b) => b.id === branchFilter)?.name || "Branch"}
                </span>
                <button
                  type="button"
                  onClick={() => setBranchFilter("all")}
                  aria-label="Clear branch filter"
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setCatalogSearch("");
                setStatusFilter("all");
                setBranchFilter("all");
              }}
              className="text-xs font-semibold text-primary hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {/* SECTION 1: Membership Plans (3-Column Card Grid on Desktop / 1-Column Mobile) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground">
            Membership plans{" "}
            <span className="text-muted-foreground font-semibold tabular-nums">
              · {filteredPlans.length}
            </span>
          </h2>

          <div className="flex items-center gap-2.5">
            {isMultiBranch && (
              <span className="text-[12.5px] text-muted-foreground">
                {selectedBranchId
                  ? branches.find((b) => b.id === selectedBranchId)?.name ||
                    "Selected branch"
                  : "All branches"}
              </span>
            )}

            {!hideHeaderActions && canManagePlans && (
              <button
                type="button"
                onClick={() => setLocalCreatePlanOpen(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Create plan</span>
              </button>
            )}
          </div>
        </div>

        {effectivePlans.length === 0 ? (
          <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
            <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-9 h-9 rounded-[10px] border border-border bg-card text-muted-foreground inline-flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <Layers className="w-4 h-4" />
                </span>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-[13.5px] font-semibold text-foreground">
                    No membership plans yet
                  </h3>
                  <p className="text-[12.5px] text-muted-foreground">
                    Create packages like Monthly, Quarterly, or Annual to enroll members and run offers.
                  </p>
                </div>
              </div>
              {!hideHeaderActions && canManagePlans && (
                <button
                  type="button"
                  onClick={() => setLocalCreatePlanOpen(true)}
                  className="min-h-[36px] px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Create plan</span>
                </button>
              )}
            </div>
          </div>
        ) : filteredPlans.length === 0 ? (
          <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
            <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-4 text-center space-y-1">
              <h3 className="text-[13.5px] font-semibold text-foreground">
                No plans match your filters
              </h3>
              <p className="text-[12.5px] text-muted-foreground">
                Try clearing your search or status filter.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredPlans.map((plan, idx) => {
              const accentColor =
                CHART_COLOR_VARS[idx % CHART_COLOR_VARS.length];
              const isBusy = actionLoadingId === plan.id;
              const expiringCount = expiringByPlan
                ? expiringByPlan[plan.id] || 0
                : undefined;

              return (
                <article
                  key={plan.id}
                  style={
                    plan.isActive
                      ? {
                          backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${accentColor} 10%, var(--card)) 0%, var(--card) 72%)`,
                          borderColor: `color-mix(in srgb, ${accentColor} 26%, var(--border))`,
                        }
                      : undefined
                  }
                  className="relative overflow-hidden rounded-[14px] border border-border bg-card p-4 sm:p-[18px] shadow-[var(--shadow-card)] flex flex-col justify-between gap-3.5 transition-all duration-150 motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)]"
                >
                  {plan.isActive && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 inset-x-4 h-[2px] opacity-85"
                      style={{
                        background: `linear-gradient(90deg, ${accentColor}, transparent 82%)`,
                      }}
                    />
                  )}
                  <div className="space-y-3">
                    {/* Card Header: Icon + Plan Title + Status Pill */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-9 h-9 rounded-[10px] border flex items-center justify-center shrink-0"
                          style={{
                            color: accentColor,
                            backgroundColor: `color-mix(in srgb, ${accentColor} 12%, var(--card))`,
                            borderColor: `color-mix(in srgb, ${accentColor} 28%, var(--border))`,
                          }}
                          aria-hidden="true"
                        >
                          <Layers className="w-4 h-4" />
                        </span>
                        <h3 className="text-[14.5px] sm:text-[15.5px] font-bold text-foreground break-words leading-snug">
                          {plan.name}
                        </h3>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 whitespace-nowrap ${
                          plan.isActive
                            ? "bg-success-bg text-success-foreground border-success-border"
                            : "bg-muted text-muted-foreground border-border"
                        }`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-current shrink-0"
                          aria-hidden="true"
                        />
                        {plan.isActive ? "Active" : "Archived"}
                      </span>
                    </div>

                    {/* Price Hero */}
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground tabular-nums leading-none">
                        ₹{plan.price.toLocaleString("en-IN")}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        / {plan.durationDays} days
                      </span>
                    </div>

                    {plan.description && (
                      <p className="text-xs text-muted-foreground line-clamp-2">
                        {plan.description}
                      </p>
                    )}

                    {/* Clean Metric Lines */}
                    <div className="space-y-2 pt-0.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Active members</span>
                        <span className="font-bold text-foreground tabular-nums">
                          {plan.activeSubscribersCount}
                        </span>
                      </div>

                      {typeof expiringCount === "number" && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Expiring soon</span>
                          <span
                            className={`font-bold tabular-nums ${
                              expiringCount > 0
                                ? "text-warning-foreground"
                                : "text-foreground"
                            }`}
                          >
                            {expiringCount}
                          </span>
                        </div>
                      )}

                      {isMultiBranch && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Availability</span>
                          <span className="font-semibold text-foreground truncate max-w-[60%] text-right">
                            {plan.branchName}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  {canManagePlans && (
                    <div className="pt-3 border-t border-divider flex items-center gap-2">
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
                        className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Edit2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTogglePlanStatus(plan)}
                        className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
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
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 2: Offers List Below (hidden when OFFERS_ENABLED=false) */}
      {OFFERS_ENABLED && (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground">
            Offers{" "}
            <span className="text-muted-foreground font-semibold tabular-nums">
              · {filteredOffers.length}
            </span>
          </h2>

          <div className="flex items-center gap-2.5">
            {!offersUnavailable && branchScopedOffers.length > 0 && (
              <span className="text-[12.5px] text-muted-foreground tabular-nums">
                {offerSummaryText}
              </span>
            )}

            {!hideHeaderActions && canManageOffers && !offersUnavailable && (
              <button
                type="button"
                disabled={activeAvailablePlans.length === 0}
                title={
                  activeAvailablePlans.length === 0
                    ? "Create an available plan first"
                    : undefined
                }
                onClick={() => setLocalCreateOfferOpen(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Create offer</span>
              </button>
            )}
          </div>
        </div>

        {offersUnavailable ? (
          <div
            role="alert"
            className="rounded-[14px] border border-destructive-border bg-destructive-bg px-4 py-3 text-xs font-semibold text-destructive-foreground"
          >
            Unable to load shared offers.
          </div>
        ) : branchScopedOffers.length === 0 ? (
          <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
            <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-9 h-9 rounded-[10px] border border-border bg-card text-muted-foreground inline-flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <Tag className="w-4 h-4" />
                </span>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-[13.5px] font-semibold text-foreground">
                    No offers yet
                  </h3>
                  <p className="text-[12.5px] text-muted-foreground">
                    {activeAvailablePlans.length === 0
                      ? "Create an active plan first to launch promotional discounts."
                      : "Create a seasonal or referral discount for your active plans."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : filteredOffers.length === 0 ? (
          <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
            <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-4 text-center space-y-1">
              <h3 className="text-[13.5px] font-semibold text-foreground">
                No offers match your filters
              </h3>
              <p className="text-[12.5px] text-muted-foreground">
                Try clearing your search or status filter.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredOffers.map((offer) => {
              const isExpiredByDate = Boolean(
                offer.validUntil && todayIST > offer.validUntil
              );
              const isScheduledFuture = Boolean(
                offer.validFrom && todayIST < offer.validFrom
              );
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
                ? `${
                    offer.validFrom
                      ? `${formatDisplayDate(offer.validFrom)} – `
                      : "Until "
                  }${formatDisplayDate(offer.validUntil)}`
                : offer.validFrom
                  ? `From ${formatDisplayDate(offer.validFrom)}`
                  : "No end date";

              const accentBorderClass = !offer.isActive
                ? "border-l-border-strong"
                : isExpiredByDate
                  ? "border-l-destructive"
                  : isScheduledFuture
                    ? "border-l-info"
                    : "border-l-[var(--chart-4)]";

              const badgeClass = !offer.isActive
                ? "bg-muted text-muted-foreground border-border"
                : isExpiredByDate
                  ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                  : isScheduledFuture
                    ? "bg-info-bg text-info-foreground border-info-border"
                    : "bg-success-bg text-success-foreground border-success-border";

              const badgeLabel = !offer.isActive
                ? "Archived"
                : isExpiredByDate
                  ? "Expired"
                  : isScheduledFuture
                    ? "Scheduled"
                    : "Active";

              return (
                <article
                  key={offer.id}
                  className={`rounded-[14px] border border-border border-l-[3px] ${accentBorderClass} bg-card px-4 py-3.5 sm:px-5 sm:py-4 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors hover:border-border-strong`}
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="w-7 h-7 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                        <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                      <h3 className="text-sm sm:text-base font-bold text-foreground break-words">
                        {offer.title}
                      </h3>
                      <span
                        className={`sm:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${badgeClass}`}
                      >
                        {badgeLabel}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground leading-relaxed sm:pl-9 break-words">
                      {applicableStr}
                      {branchStr ? ` · ${branchStr}` : ""}
                      {" · "}
                      {validityStr}
                      {offer.usageLimit ? ` · Limit ${offer.usageLimit}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-2.5 sm:gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-divider">
                    <div className="flex items-center gap-2.5">
                      <span className="text-base sm:text-lg font-bold text-foreground tabular-nums whitespace-nowrap">
                        {offer.discountType === "percentage"
                          ? `${offer.discountValue}% off`
                          : `₹${offer.discountValue.toLocaleString("en-IN")} off`}
                      </span>
                      <span
                        className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 whitespace-nowrap ${badgeClass}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-current shrink-0"
                          aria-hidden="true"
                        />
                        {badgeLabel}
                      </span>
                    </div>

                    {canManageOffers && !offersUnavailable && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOfferToEdit(offer);
                            setEditOfferModalOpen(true);
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleToggleOfferStatus(offer.id, !offer.isActive)
                          }
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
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
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* Plan Modals */}
      <CreatePlanModal
        gymId={gymId}
        branches={branches}
        defaultBranchId={selectedBranchId}
        isOpen={createPlanModalOpen}
        onClose={closeCreatePlanModal}
        onSuccess={(newPlan) => {
          closeCreatePlanModal();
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

      {/* Offer Modals (hidden when OFFERS_ENABLED=false) */}
      {OFFERS_ENABLED && (
      <>
      <CreateOfferModal
        gymId={gymId}
        availablePlans={activeAvailablePlans.map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
        }))}
        availableBranches={branches}
        isOpen={createOfferModalOpen}
        onClose={closeCreateOfferModal}
        onSuccess={() => {
          closeCreateOfferModal();
          offerSaved();
        }}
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
        onUpdate={offerSaved}
        onToggleStatus={handleToggleOfferStatus}
        onDelete={async id => {
          try {
            const result = await saveOfferAction("remove", { id, gymId });
            if (result.success) router.refresh();
            return result.success;
          } catch {
            return false;
          }
        }}
      />
      </>
      )}
    </div>
  );
}
