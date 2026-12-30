"use client";

import { setPreferenceCookie } from "@/lib/preference-cookie";
import { useState, useMemo, startTransition, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Wallet,
  Building2,
  MoreVertical,
  Eye,
  Edit2,
  Trash2,
  Home,
  Zap,
  Users,
  Dumbbell,
  Wrench,
  Megaphone,
  Receipt,
  Plus,
  AlertCircle,
  Search,
  SlidersHorizontal,
  X,
  BarChart3,
  ChevronRight,
} from "lucide-react";
import {
  RecordExpenseModal,
  ViewExpenseModal,
  EditExpenseModal,
  DeleteExpenseModal,
  getCategoryLabel,
  getPaymentMethodLabel,
  formatVoucherId,
  type ExpenseItem,
} from "@/components/expenses/expense-modals";
import { ExpenseCategoryDonutChart } from "@/components/expenses/expense-charts";
import {
  type ExpensePeriod,
  resolveCoverageStartDate,
  getExpensePeriodOptions,
  filterCountableExpenses,
  filterExpensesByPeriod,
  buildCategoryBreakdown,
  formatINR,
} from "@/lib/expenses/expense-analytics";
import { formatDate } from "@/lib/utils";

interface ExpenseOverviewClientProps {
  gymId: string;
  branches: { id: string; name: string }[];
  selectedBranchId?: string | null;
  canSelectAllBranches?: boolean;
  initialExpenses: ExpenseItem[];
  canManage: boolean;
  canDelete?: boolean;
  todayStr: string;
  gymCreatedDate?: string | null;
  queryError?: string | null;
}

type SemanticTone = "red" | "blue" | "amber";

const TONE_VARS: Record<SemanticTone, CSSProperties> = {
  red: {
    "--tone": "var(--destructive-foreground)",
    "--tone-solid": "var(--destructive)",
    "--tone-bg": "var(--destructive-bg)",
    "--tone-edge": "var(--destructive-border)",
    "--tone-soft": "color-mix(in srgb, var(--destructive) 13%, var(--card))",
  } as CSSProperties,
  blue: {
    "--tone": "var(--info-foreground)",
    "--tone-solid": "var(--info)",
    "--tone-bg": "var(--info-bg)",
    "--tone-edge": "var(--info-border)",
    "--tone-soft": "color-mix(in srgb, var(--info) 13%, var(--card))",
  } as CSSProperties,
  amber: {
    "--tone": "var(--warning-foreground)",
    "--tone-solid": "var(--warning)",
    "--tone-bg": "var(--warning-bg)",
    "--tone-edge": "var(--warning-border)",
    "--tone-soft": "color-mix(in srgb, var(--warning) 14%, var(--card))",
  } as CSSProperties,
};

const CATEGORY_CHART_COLORS: Record<string, string> = {
  rent: "var(--chart-1)",
  salaries: "var(--chart-2)",
  electricity: "var(--chart-3)",
  equipment: "var(--chart-4)",
  maintenance: "var(--chart-5)",
  marketing: "var(--chart-6)",
  miscellaneous: "var(--muted-foreground)",
  other: "var(--info)",
};

function getCategoryIcon(category: string) {
  switch (category) {
    case "rent":
      return Home;
    case "electricity":
      return Zap;
    case "salaries":
      return Users;
    case "equipment":
      return Dumbbell;
    case "maintenance":
      return Wrench;
    case "marketing":
      return Megaphone;
    default:
      return Receipt;
  }
}

function ExpenseKpiTile({
  tone,
  label,
  value,
  badge,
  icon: Icon,
  compactValue = false,
  onClick,
  active = false,
}: {
  tone: SemanticTone;
  label: string;
  value: string | number;
  badge: string;
  icon: typeof Wallet;
  compactValue?: boolean;
  onClick?: () => void;
  active?: boolean;
}) {
  const classes = `group relative isolate overflow-hidden flex flex-col justify-between gap-1 sm:gap-1.5 min-w-0 w-full rounded-[12px] sm:rounded-[14px] border px-2 py-2 sm:px-3.5 sm:py-3 lg:px-4 lg:py-3.5 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none ${
    onClick
      ? "sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      : ""
  } ${active ? "ring-1 ring-inset ring-[var(--tone-solid)]" : ""}`;

  const style: CSSProperties = {
    ...TONE_VARS[tone],
    background: "linear-gradient(135deg, var(--tone-bg) 0%, var(--card) 86%)",
    borderColor: active ? "var(--tone-solid)" : "var(--tone-edge)",
  };

  const inner = (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-2.5 sm:inset-x-3.5 h-[2px] opacity-85"
        style={{
          background:
            "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.22] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow:
            "0 0 0 12px color-mix(in srgb, var(--tone-edge) 18%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1 min-w-0">
        <span className="text-[11.5px] min-[390px]:text-[12px] sm:text-[13px] font-semibold text-text-secondary leading-tight truncate">
          {label}
        </span>
        <span
          className="hidden md:inline-flex w-[30px] h-[30px] rounded-[8px] border items-center justify-center shrink-0"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
          aria-hidden="true"
        >
          <Icon className="w-4 h-4" />
        </span>
      </div>

      <div
        className={`font-bold tracking-[-0.03em] text-foreground leading-[1.12] tabular-nums whitespace-nowrap overflow-hidden text-ellipsis ${
          compactValue
            ? "text-[clamp(12.5px,3.7vw,17px)] sm:text-[21px] lg:text-[24px]"
            : "text-[clamp(14px,4.5vw,20px)] sm:text-[24px] lg:text-[26px]"
        }`}
      >
        {value}
      </div>

      <div className="flex items-center min-w-0">
        <span
          className="inline-flex items-center max-w-full rounded-full border px-1.5 sm:px-2 py-[2px] text-[10.5px] min-[390px]:text-[11.5px] sm:text-[12px] font-semibold leading-tight truncate tabular-nums -ml-[1px]"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
        >
          {badge}
        </span>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        style={style}
        className={classes}
      >
        {inner}
      </button>
    );
  }

  return (
    <div style={style} className={classes}>
      {inner}
    </div>
  );
}

export function ExpenseOverviewClient({
  gymId,
  branches,
  selectedBranchId: initialSelectedBranchId,
  canSelectAllBranches = true,
  initialExpenses,
  canManage,
  canDelete = false,
  todayStr,
  gymCreatedDate = null,
  queryError = null,
}: ExpenseOverviewClientProps) {
  const router = useRouter();
  const isMultiBranch = branches.length > 1;
  const resolvedInitialBranch =
    initialSelectedBranchId &&
    branches.some((b) => b.id === initialSelectedBranchId)
      ? initialSelectedBranchId
      : canSelectAllBranches
        ? "all"
        : branches[0]?.id || "all";

  const [period, setPeriod] = useState<ExpensePeriod>("this_month");
  const [customStartDate, setCustomStartDate] = useState<string>(
    `${todayStr.slice(0, 7)}-01`
  );
  const [customEndDate, setCustomEndDate] = useState<string>(todayStr);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    resolvedInitialBranch
  );
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Modals (unchanged)
  const [isRecordOpen, setIsRecordOpen] = useState(false);
  const [viewingExpense, setViewingExpense] = useState<ExpenseItem | null>(null);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<ExpenseItem | null>(
    null
  );

  function handleBranchChange(nextBranchId: string) {
    setSelectedBranchId(nextBranchId);
    if (typeof document !== "undefined") {
      setPreferenceCookie("gymapra_branch_" + gymId, nextBranchId, 2592000);
    }
    const query =
      nextBranchId === "all"
        ? "?branchId=all"
        : `?branchId=${encodeURIComponent(nextBranchId)}`;
    startTransition(() => {
      router.push(`/app/${gymId}/expenses${query}`);
    });
  }

  // 1. Authorized branch & countable status scope
  const branchExpenses = useMemo(() => {
    const active = filterCountableExpenses(initialExpenses);
    if (selectedBranchId === "all") return active;
    return active.filter((e) => e.branch_id === selectedBranchId);
  }, [initialExpenses, selectedBranchId]);

  // 2. Historical reporting coverage & period options
  const coverageStartDate = useMemo(
    () => resolveCoverageStartDate(branchExpenses, gymCreatedDate, todayStr),
    [branchExpenses, gymCreatedDate, todayStr]
  );

  const periodOptions = useMemo(() => {
    const all = getExpensePeriodOptions(
      todayStr,
      coverageStartDate,
      branchExpenses,
      { startDate: customStartDate, endDate: customEndDate }
    );
    return all.filter((opt) => opt.hasCoverage);
  }, [todayStr, coverageStartDate, branchExpenses, customStartDate, customEndDate]);

  const activePeriodOption = useMemo(() => {
    return (
      periodOptions.find((o) => o.value === period) ||
      periodOptions.find((o) => o.value === "this_month") ||
      periodOptions[0]
    );
  }, [periodOptions, period]);

  // 3. Period-filtered expenses
  const periodExpenses = useMemo(() => {
    if (!activePeriodOption) return branchExpenses;
    return filterExpensesByPeriod(branchExpenses, activePeriodOption);
  }, [branchExpenses, activePeriodOption]);

  // 4. Category breakdown (drives donut + top category KPI + filter chips)
  const categoryBreakdown = useMemo(
    () => buildCategoryBreakdown(periodExpenses),
    [periodExpenses]
  );

  // 5. Reconciled KPI totals & optional prior comparison badge
  const { totalExpenses, expenseCount, comparisonBadge, topCategory } =
    useMemo(() => {
      const sum = periodExpenses.reduce((acc, e) => acc + Number(e.amount), 0);
      const roundedSum = Math.round(sum * 100) / 100;

      let badge = "Expenses";
      if (
        activePeriodOption?.hasPriorCoverage &&
        activePeriodOption.priorStartDate &&
        activePeriodOption.priorEndDate
      ) {
        const priorSum = branchExpenses
          .filter(
            (e) =>
              e.expense_date >= activePeriodOption.priorStartDate! &&
              e.expense_date <= activePeriodOption.priorEndDate!
          )
          .reduce((acc, e) => acc + Number(e.amount), 0);

        if (priorSum > 0) {
          const pct = Math.round(((roundedSum - priorSum) / priorSum) * 100);
          badge = `${pct > 0 ? "+" : ""}${pct}% ${activePeriodOption.priorLabel}`;
        }
      }

      const top = categoryBreakdown.items[0] || null;
      return {
        totalExpenses: roundedSum,
        expenseCount: periodExpenses.length,
        comparisonBadge: badge,
        topCategory: top,
      };
    }, [
      periodExpenses,
      activePeriodOption,
      branchExpenses,
      categoryBreakdown.items,
    ]);

  // 6. Search + category filtered transactions list
  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodExpenses.filter((exp) => {
      if (categoryFilter && exp.category !== categoryFilter) return false;
      if (!q) return true;
      const catLabel = getCategoryLabel(exp.category).toLowerCase();
      const branchLabel = (exp.branch_name || "").toLowerCase();
      const desc = (exp.description || "").toLowerCase();
      const methodLabel = getPaymentMethodLabel(exp.payment_method).toLowerCase();
      return (
        desc.includes(q) ||
        catLabel.includes(q) ||
        branchLabel.includes(q) ||
        methodLabel.includes(q) ||
        String(exp.amount).includes(q)
      );
    });
  }, [periodExpenses, categoryFilter, searchQuery]);

  const activePeriodLabel = activePeriodOption?.label || "This month";
  const viewAllParams = new URLSearchParams();
  viewAllParams.set("period", activePeriodOption?.value || "this_month");
  if (selectedBranchId && selectedBranchId !== "all") {
    viewAllParams.set("branchId", selectedBranchId);
  }
  if (activePeriodOption?.value === "custom") {
    if (activePeriodOption.startDate) {
      viewAllParams.set("startDate", activePeriodOption.startDate);
    }
    viewAllParams.set("endDate", activePeriodOption.endDate);
  }
  if (categoryFilter) {
    viewAllParams.set("category", categoryFilter);
  }
  const viewAllHref = `/app/${gymId}/expenses/all?${viewAllParams.toString()}`;

  const hasActiveFilter = Boolean(categoryFilter || searchQuery.trim());

  return (
    <div className="space-y-3.5 sm:space-y-4 text-foreground">
      {/* Unified Top Header (matching Payments) */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:flex sm:items-center sm:justify-between gap-2 sm:gap-3">
        <h1 className="col-start-1 row-start-1 text-xl sm:text-2xl font-bold tracking-[-0.025em] text-foreground leading-tight whitespace-nowrap">
          Expenses
        </h1>

        <div className="contents sm:flex sm:items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="col-span-2 row-start-2 w-full sm:w-[210px]">
            <select
              value={activePeriodOption?.value || "this_month"}
              onChange={(e) => {
                setPeriod(e.target.value as ExpensePeriod);
                setCategoryFilter(null);
              }}
              aria-label="Select reporting period"
              className="w-full h-[38px] sm:h-[39px] px-3 rounded-[10px] border border-input bg-input-bg text-[12.5px] sm:text-[13px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              {periodOptions.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-popover text-popover-foreground"
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => setIsRecordOpen(true)}
              className="col-start-2 row-start-1 justify-self-end h-[36px] sm:h-[39px] px-3 sm:px-3.5 rounded-[9px] bg-primary hover:bg-primary-hover text-primary-foreground text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer whitespace-nowrap shadow-[var(--shadow-card)]"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="hidden sm:inline">Add expense</span>
              <span className="sm:hidden">Expense</span>
            </button>
          )}
        </div>
      </div>

      {/* Custom Date Range Inputs (when period === 'custom') */}
      {period === "custom" && (
        <div className="rounded-[12px] border border-border bg-card p-3 shadow-[var(--shadow-card)] flex flex-wrap items-center gap-2">
          <div className="w-[160px]">
            <input
              type="date"
              aria-label="Custom start date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-[13px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
            />
          </div>
          <span className="text-[13px] text-muted-foreground">–</span>
          <div className="w-[160px]">
            <input
              type="date"
              aria-label="Custom end date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-[13px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
            />
          </div>
        </div>
      )}

      {/* Query Error State */}
      {queryError && (
        <div
          role="alert"
          className="p-3.5 rounded-[14px] bg-destructive-bg border border-destructive-border text-destructive-foreground text-[13px] font-semibold flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Unable to load expenses: {queryError}</span>
        </div>
      )}

      {/* 3-Column Tinted KPI Cards (always 3-up, compact on 320px/390px) */}
      <section
        aria-label="Expense overview metrics"
        className="grid grid-cols-3 gap-1.5 sm:gap-3"
      >
        <ExpenseKpiTile
          tone="red"
          label="Total spent"
          value={
            queryError
              ? "—"
              : formatINR(totalExpenses, totalExpenses % 1 !== 0)
          }
          badge={queryError ? "Unavailable" : comparisonBadge}
          icon={Wallet}
          onClick={() => setCategoryFilter(null)}
        />

        <ExpenseKpiTile
          tone="blue"
          label="Transactions"
          value={queryError ? "—" : expenseCount}
          badge={
            queryError
              ? "Unavailable"
              : `${categoryBreakdown.items.length} ${
                  categoryBreakdown.items.length === 1
                    ? "category"
                    : "categories"
                }`
          }
          icon={Receipt}
          onClick={() => setCategoryFilter(null)}
        />

        <ExpenseKpiTile
          tone="amber"
          label="Top category"
          value={queryError ? "—" : topCategory ? topCategory.label : "—"}
          badge={
            queryError
              ? "Unavailable"
              : formatINR(topCategory ? topCategory.amount : 0)
          }
          icon={BarChart3}
          compactValue
          active={Boolean(topCategory && categoryFilter === topCategory.category)}
          onClick={
            topCategory
              ? () =>
                  setCategoryFilter((prev) =>
                    prev === topCategory.category ? null : topCategory.category
                  )
              : undefined
          }
        />
      </section>

      {/* Expense Breakdown Card (Interactive SVG Doughnut + Full Untruncated Legend Rows) */}
      <ExpenseCategoryDonutChart
        total={categoryBreakdown.total}
        items={categoryBreakdown.items}
        periodLabel={activePeriodLabel}
        error={queryError}
        selectedCategory={categoryFilter}
        onSelectCategory={setCategoryFilter}
      />

      {/* Transactions Section */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground">
            Transactions{" "}
            <span className="text-muted-foreground font-semibold tabular-nums">
              · {filteredTransactions.length}
            </span>
          </h2>

          <div className="flex items-center gap-2.5">
            {isMultiBranch && (
              <div className="w-[160px] shrink-0">
                <select
                  value={selectedBranchId}
                  onChange={(e) => handleBranchChange(e.target.value)}
                  aria-label="Filter by branch"
                  className="w-full h-[34px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                >
                  {canSelectAllBranches && (
                    <option
                      value="all"
                      className="bg-popover text-popover-foreground"
                    >
                      All branches
                    </option>
                  )}
                  {branches.map((b) => (
                    <option
                      key={b.id}
                      value={b.id}
                      className="bg-popover text-popover-foreground"
                    >
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <Link
              href={viewAllHref}
              className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline shrink-0 whitespace-nowrap"
            >
              <span>All records</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Search + Filters Button */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
          <label className="relative min-w-0 block">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search expenses"
              aria-label="Search expenses"
              className="w-full h-[42px] pl-9 pr-8 rounded-[10px] bg-card border border-border-strong text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear expense search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>

          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((prev) => !prev)}
            className={`h-[42px] px-3.5 rounded-[10px] border text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              categoryFilter || filtersOpen
                ? "border-primary/50 bg-accent text-foreground"
                : "border-border-strong bg-card hover:bg-hover text-foreground"
            }`}
          >
            <SlidersHorizontal
              className="w-3.5 h-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>Filters</span>
            {categoryFilter && (
              <span
                className="w-2 h-2 rounded-full bg-primary shrink-0"
                aria-label="Active category filter"
              />
            )}
          </button>
        </div>

        {/* Expandable Category Filter Chips */}
        {filtersOpen && (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter expenses by category"
          >
            <button
              type="button"
              onClick={() => setCategoryFilter(null)}
              aria-pressed={categoryFilter === null}
              className={`min-h-[32px] px-3 rounded-full text-[12px] font-semibold border transition-colors cursor-pointer ${
                categoryFilter === null
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-text-secondary border-border hover:text-foreground hover:bg-hover"
              }`}
            >
              All
            </button>
            {categoryBreakdown.items.map((item) => {
              const active = categoryFilter === item.category;
              return (
                <button
                  key={item.category}
                  type="button"
                  onClick={() => setCategoryFilter(active ? null : item.category)}
                  aria-pressed={active}
                  className={`min-h-[32px] px-3 rounded-full text-[12px] font-semibold border transition-colors cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-text-secondary border-border hover:text-foreground hover:bg-hover"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            {categoryBreakdown.items.length === 0 && (
              <span className="text-[12px] text-muted-foreground py-1">
                No categories in this period yet.
              </span>
            )}
          </div>
        )}

        {/* Ledger Card */}
        <div className="rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)]">
          {queryError ? (
            <div className="p-6 text-center text-xs text-destructive-foreground">
              Failed to load expense transactions.
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="p-3.5">
              <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-7 text-center space-y-1.5">
                <p className="text-[13.5px] font-semibold text-foreground">
                  {hasActiveFilter
                    ? "No matching expenses"
                    : `No expenses recorded in ${activePeriodLabel.toLowerCase()}`}
                </p>
                <p className="text-[12.5px] text-muted-foreground">
                  {hasActiveFilter
                    ? "Try clearing your search or category filter."
                    : "Track rent, salaries, utilities, and equipment maintenance here."}
                </p>
                {hasActiveFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter(null);
                      setSearchQuery("");
                    }}
                    className="mt-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Clear filters
                  </button>
                ) : (
                  canManage && (
                    <button
                      type="button"
                      onClick={() => setIsRecordOpen(true)}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add your first expense</span>
                    </button>
                  )
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {filteredTransactions.map((exp, idx) => {
                const Icon = getCategoryIcon(exp.category);
                const colorVar =
                  CATEGORY_CHART_COLORS[exp.category] || "var(--chart-1)";
                const label = getCategoryLabel(exp.category);
                const voucherId = formatVoucherId(exp.id);
                const isMenuOpen = openMenuId === exp.id;
                const openUpward =
                  filteredTransactions.length >= 2 &&
                  idx >= filteredTransactions.length - 2 &&
                  idx > 0;

                return (
                  <div
                    key={exp.id}
                    className={`relative px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2.5 sm:gap-3 hover:bg-hover/50 transition-colors first:rounded-t-[13px] last:rounded-b-[13px] ${
                      isMenuOpen ? "z-50" : ""
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setViewingExpense(exp)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                    >
                      <span
                        aria-hidden="true"
                        className="w-[38px] h-[38px] rounded-[10px] border inline-flex items-center justify-center shrink-0"
                        style={{
                          color: colorVar,
                          backgroundColor: `color-mix(in srgb, ${colorVar} 12%, var(--card))`,
                          borderColor: `color-mix(in srgb, ${colorVar} 28%, var(--border))`,
                        }}
                      >
                        <Icon className="w-[17px] h-[17px]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                          {exp.description || label}
                        </div>
                        <div className="text-[12px] text-muted-foreground truncate">
                          {label}
                          {isMultiBranch && exp.branch_name
                            ? ` · ${exp.branch_name}`
                            : ""}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <div className="text-right">
                        <div className="text-[13.5px] sm:text-[14px] font-bold text-foreground tabular-nums whitespace-nowrap">
                          {formatINR(
                            Number(exp.amount),
                            Number(exp.amount) % 1 !== 0
                          )}
                        </div>
                        <div className="text-[11.5px] text-muted-foreground whitespace-nowrap tabular-nums">
                          {formatDate(exp.expense_date)}
                        </div>
                      </div>

                      <div className="relative">
                        <button
                          type="button"
                          aria-label={`Actions for ${voucherId}`}
                          aria-expanded={isMenuOpen}
                          onClick={() =>
                            setOpenMenuId((prev) =>
                              prev === exp.id ? null : exp.id
                            )
                          }
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-hover text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <>
                            <div
                              className="fixed inset-0 z-40"
                              onClick={() => setOpenMenuId(null)}
                            />
                            <div
                              className={`absolute right-0 ${
                                openUpward ? "bottom-9" : "top-9"
                              } w-44 bg-popover text-popover-foreground border border-border rounded-[var(--radius)] shadow-[var(--shadow-popover)] p-1.5 z-50 text-xs font-semibold`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setViewingExpense(exp);
                                }}
                                className="w-full h-9 flex items-center gap-2 px-3 rounded-lg hover:bg-hover cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-primary" />
                                <span>View Voucher</span>
                              </button>
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setEditingExpense(exp);
                                  }}
                                  className="w-full h-9 flex items-center gap-2 px-3 rounded-lg hover:bg-hover cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5 text-foreground" />
                                  <span>Edit Expense</span>
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setDeletingExpense(exp);
                                  }}
                                  className="w-full h-9 flex items-center gap-2 px-3 rounded-lg hover:bg-destructive-bg text-destructive-foreground cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete Expense</span>
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Modals (unchanged) */}
      <RecordExpenseModal
        gymId={gymId}
        branches={branches}
        selectedBranchId={
          selectedBranchId !== "all"
            ? selectedBranchId
            : initialSelectedBranchId || null
        }
        isOpen={isRecordOpen}
        onClose={() => setIsRecordOpen(false)}
      />

      {viewingExpense && (
        <ViewExpenseModal
          expense={viewingExpense}
          isOpen={true}
          onClose={() => setViewingExpense(null)}
          onEdit={canManage ? (exp) => setEditingExpense(exp) : undefined}
        />
      )}

      {editingExpense && (
        <EditExpenseModal
          gymId={gymId}
          branches={branches}
          expense={editingExpense}
          isOpen={true}
          onClose={() => setEditingExpense(null)}
        />
      )}

      {deletingExpense && (
        <DeleteExpenseModal
          gymId={gymId}
          expense={deletingExpense}
          canDelete={canDelete}
          isOpen={true}
          onClose={() => setDeletingExpense(null)}
        />
      )}
    </div>
  );
}