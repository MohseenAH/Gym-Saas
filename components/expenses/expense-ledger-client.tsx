"use client";

import { setPreferenceCookie } from "@/lib/preference-cookie";
import { useState, useMemo, startTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  Receipt,
  Layers,
  Eye,
  Edit2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Plus,
  ArrowLeft,
  X,
  MoreHorizontal,
  Banknote,
  QrCode,
  Landmark,
  CreditCard,
  FileText,
  Wallet,
  SlidersHorizontal,
  RotateCcw,
  ArrowUpDown,
  AlertCircle,
  Home,
  Zap,
  Users,
  Dumbbell,
  Wrench,
  Megaphone,
} from "lucide-react";
import { KpiCard } from "@/components/ui/kpi-card";
import {
  RecordExpenseModal,
  ViewExpenseModal,
  EditExpenseModal,
  DeleteExpenseModal,
  getCategoryBadgeClass,
  getCategoryLabel,
  getPaymentMethodLabel,
  formatVoucherId,
  type ExpenseItem,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
} from "@/components/expenses/expense-modals";
import {
  type ExpensePeriod,
  CATEGORY_VISUALS,
  resolveCoverageStartDate,
  getExpensePeriodOptions,
  isValidExpensePeriod,
  filterCountableExpenses,
  filterExpensesByPeriod,
  formatINR,
} from "@/lib/expenses/expense-analytics";
import { formatDate, getTodayIST } from "@/lib/utils";

type ExpenseSortOption = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";

interface ExpenseLedgerClientProps {
  gymId: string;
  branches: { id: string; name: string }[];
  selectedBranchId?: string | null;
  canSelectAllBranches?: boolean;
  initialExpenses: ExpenseItem[];
  canManage: boolean;
  canDelete: boolean;
  todayStr?: string;
  gymCreatedDate?: string | null;
  initialCategory?: string;
  initialPeriod?: string;
  initialCustomStartDate?: string;
  initialCustomEndDate?: string;
  queryError?: string | null;
}

function renderMethodIcon(method: string) {
  if (method === "upi") return <QrCode className="w-3.5 h-3.5 text-primary shrink-0" />;
  if (method === "bank_transfer")
    return <Landmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
  if (method === "card")
    return <CreditCard className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />;
  if (method === "cash")
    return <Banknote className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
  return <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
}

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

export function ExpenseLedgerClient({
  gymId,
  branches,
  selectedBranchId: initialSelectedBranchId,
  canSelectAllBranches = true,
  initialExpenses,
  canManage,
  canDelete,
  todayStr: providedTodayStr,
  gymCreatedDate = null,
  initialCategory,
  initialPeriod,
  initialCustomStartDate,
  initialCustomEndDate,
  queryError = null,
}: ExpenseLedgerClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlCategory = searchParams.get("category") || initialCategory || "all";
  const urlPeriod = searchParams.get("period") || initialPeriod || "all_time";
  const resolvedInitialPeriod: ExpensePeriod = isValidExpensePeriod(urlPeriod)
    ? urlPeriod
    : "all_time";

  const todayStr = providedTodayStr || getTodayIST();
  const resolvedInitialBranch =
    initialSelectedBranchId &&
    branches.some((b) => b.id === initialSelectedBranchId)
      ? initialSelectedBranchId
      : canSelectAllBranches
      ? "all"
      : branches[0]?.id || "all";

  // Filter & Sort States
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>(urlCategory);
  const [selectedMethod, setSelectedMethod] = useState<string>("all");
  const [selectedPeriod, setSelectedPeriod] = useState<ExpensePeriod>(resolvedInitialPeriod);
  const [customStartDate, setCustomStartDate] = useState<string>(
    searchParams.get("startDate") ||
      initialCustomStartDate ||
      `${todayStr.slice(0, 7)}-01`
  );
  const [customEndDate, setCustomEndDate] = useState<string>(
    searchParams.get("endDate") || initialCustomEndDate || todayStr
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string>(resolvedInitialBranch);
  const [sortBy, setSortBy] = useState<ExpenseSortOption>("date_desc");
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Pagination & Row Menu State
  const [currentPage, setCurrentPage] = useState(1);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const pageSize = 10;

  // Modals state
  const [isRecordOpen, setIsRecordOpen] = useState(false);
  const [viewingExpense, setViewingExpense] = useState<ExpenseItem | null>(null);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<ExpenseItem | null>(null);

  const activeCreateBranchContext =
    selectedBranchId !== "all"
      ? selectedBranchId
      : initialSelectedBranchId || null;

  const countableExpenses = useMemo(
    () => filterCountableExpenses(initialExpenses),
    [initialExpenses]
  );

  const coverageStartDate = useMemo(
    () => resolveCoverageStartDate(countableExpenses, gymCreatedDate, todayStr),
    [countableExpenses, gymCreatedDate, todayStr]
  );

  const periodOptions = useMemo(() => {
    const all = getExpensePeriodOptions(
      todayStr,
      coverageStartDate,
      countableExpenses,
      { startDate: customStartDate, endDate: customEndDate }
    );
    return all.filter((opt) => opt.hasCoverage);
  }, [todayStr, coverageStartDate, countableExpenses, customStartDate, customEndDate]);

  const activePeriodOption = useMemo(
    () =>
      periodOptions.find((o) => o.value === selectedPeriod) ||
      periodOptions.find((o) => o.value === "all_time") ||
      periodOptions[0],
    [periodOptions, selectedPeriod]
  );

  function handleBranchChange(nextBranchId: string) {
    setSelectedBranchId(nextBranchId);
    setCurrentPage(1);
    if (typeof document !== "undefined") {
      setPreferenceCookie("gymapra_branch_" + gymId, nextBranchId, 2592000);
    }
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("branchId", nextBranchId);
    startTransition(() => {
      router.push(`/app/${gymId}/expenses/all?${nextParams.toString()}`);
    });
  }

  function handleCategoryChange(cat: string) {
    setSelectedCategory(cat);
    setCurrentPage(1);
  }

  function handleMethodChange(m: string) {
    setSelectedMethod(m);
    setCurrentPage(1);
  }

  function handlePeriodChange(p: ExpensePeriod) {
    setSelectedPeriod(p);
    setCurrentPage(1);
  }

  function handleSearchChange(s: string) {
    setSearch(s);
    setCurrentPage(1);
  }

  function handleSortChange(s: ExpenseSortOption) {
    setSortBy(s);
    setCurrentPage(1);
  }

  function handleResetFilters() {
    setSelectedCategory("all");
    setSelectedMethod("all");
    setSelectedPeriod("all_time");
    if (canSelectAllBranches && selectedBranchId !== "all") {
      handleBranchChange("all");
    }
    setSortBy("date_desc");
    setSearch("");
    setCurrentPage(1);
  }

  // Filter + sort across complete authorized & countable dataset
  const filteredExpenses = useMemo(() => {
    const byPeriod = activePeriodOption
      ? filterExpensesByPeriod(countableExpenses, activePeriodOption)
      : countableExpenses;

    const filtered = byPeriod.filter((expense) => {
      if (selectedBranchId !== "all" && expense.branch_id !== selectedBranchId) {
        return false;
      }
      if (selectedCategory !== "all" && expense.category !== selectedCategory) {
        return false;
      }
      if (selectedMethod !== "all" && expense.payment_method !== selectedMethod) {
        return false;
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        const voucher = formatVoucherId(expense.id).toLowerCase();
        const desc = (expense.description || "").toLowerCase();
        const cat = expense.category.toLowerCase();
        const catLabel = getCategoryLabel(expense.category).toLowerCase();
        const branchName = (
          expense.branch_name ||
          expense.branches?.name ||
          ""
        ).toLowerCase();

        return (
          voucher.includes(q) ||
          desc.includes(q) ||
          cat.includes(q) ||
          catLabel.includes(q) ||
          branchName.includes(q)
        );
      }

      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === "date_asc") {
        return a.expense_date.localeCompare(b.expense_date);
      }
      if (sortBy === "amount_desc") {
        return Number(b.amount) - Number(a.amount);
      }
      if (sortBy === "amount_asc") {
        return Number(a.amount) - Number(b.amount);
      }
      return b.expense_date.localeCompare(a.expense_date);
    });
    return sorted;
  }, [
    countableExpenses,
    activePeriodOption,
    selectedBranchId,
    selectedCategory,
    selectedMethod,
    search,
    sortBy,
  ]);

  // Complete-dataset summary KPIs (NOT just visible page)
  const { filteredTotal, filteredCount, largestCategory } = useMemo(() => {
    let sum = 0;
    const map: Record<string, number> = {};
    for (const e of filteredExpenses) {
      const amt = Number(e.amount);
      sum += amt;
      map[e.category] = (map[e.category] || 0) + amt;
    }

    const roundedSum = Math.round(sum * 100) / 100;
    const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) {
      return {
        filteredTotal: roundedSum,
        filteredCount: 0,
        largestCategory: { label: "None", amount: 0, pct: 0 },
      };
    }

    const topKey = entries[0][0];
    const topAmt = Math.round(entries[0][1] * 100) / 100;
    const pct = roundedSum > 0 ? Math.round((topAmt / roundedSum) * 1000) / 10 : 0;

    return {
      filteredTotal: roundedSum,
      filteredCount: filteredExpenses.length,
      largestCategory: {
        label: getCategoryLabel(topKey),
        amount: topAmt,
        pct,
      },
    };
  }, [filteredExpenses]);

  // Clamped pagination
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedExpenses = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredExpenses.slice(start, start + pageSize);
  }, [filteredExpenses, safePage, pageSize]);

  const pageStart = filteredCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const pageEnd = Math.min(safePage * pageSize, filteredCount);

  const activeFilterCount =
    (selectedCategory !== "all" ? 1 : 0) +
    (selectedMethod !== "all" ? 1 : 0) +
    (selectedPeriod !== "all_time" ? 1 : 0) +
    (selectedBranchId !== "all" ? 1 : 0) +
    (sortBy !== "date_desc" ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0 || Boolean(search.trim());
  const showBranchColumn = branches.length > 1;

  return (
    <div className="space-y-4 sm:space-y-5 text-foreground">
      {/* 1. Back Navigation & Compact Page Header */}
      <div className="space-y-1.5">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 text-xs text-muted-foreground font-semibold"
        >
          <Link
            href={
              selectedBranchId !== "all"
                ? `/app/${gymId}/expenses?branchId=${encodeURIComponent(selectedBranchId)}`
                : `/app/${gymId}/expenses`
            }
            className="hover:text-primary transition-colors inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Expenses</span>
          </Link>
          <span>/</span>
          <span className="text-foreground">All Expenses</span>
        </nav>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <h1 className="text-lg sm:text-2xl font-black text-foreground tracking-tight truncate">
              All Expenses
            </h1>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => setIsRecordOpen(true)}
              className="h-9 sm:h-10 px-3.5 sm:px-4 bg-primary hover:opacity-95 text-primary-foreground rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Expense</span>
            </button>
          )}
        </div>
      </div>

      {/* Query Error Banner */}
      {queryError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-semibold flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Unable to load expense records: {queryError}</span>
        </div>
      )}

      {/* 2. Three Compact Summary Cards (Desktop: 3 in one row; Mobile: 2 + 1 full-width) */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-4">
        <KpiCard
          expenseCompact
          label="Total Expenses"
          value={formatINR(filteredTotal, filteredTotal % 1 !== 0)}
          variant="slate"
          icon={<Wallet className="w-4 h-4" />}
        />
        <KpiCard
          expenseCompact
          label="Number of Expenses"
          value={filteredCount}
          variant="slate"
          icon={<Receipt className="w-4 h-4" />}
          subtext={filteredCount === 1 ? "1 record" : `${filteredCount} records`}
        />
        <div className="col-span-2 md:col-span-1">
          <KpiCard
            expenseCompact
            label="Largest Category"
            value={largestCategory.label}
            variant="slate"
            icon={<Layers className="w-4 h-4" />}
            subtext={
              largestCategory.amount > 0
                ? `${formatINR(largestCategory.amount)} (${largestCategory.pct.toFixed(
                    largestCategory.pct % 1 === 0 ? 0 : 1
                  )}%)`
                : "No records"
            }
          />
        </div>
      </div>

      {/* 3. Search & Filter Toolbar */}
      <div className="bg-card p-3 sm:p-4 rounded-2xl border border-border shadow-2xs space-y-3">
        <div className="flex items-center gap-2">
          {/* Full-width Search */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by description, category, or voucher..."
              aria-label="Search expenses"
              className="w-full h-10 pl-10 pr-9 bg-background border border-input rounded-xl text-xs sm:text-sm font-medium text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/35 placeholder:text-muted-foreground"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => handleSearchChange("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Mobile Compact Filter Button */}
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            aria-label="Open expense filters"
            className={`lg:hidden h-10 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
              activeFilterCount > 0
                ? "bg-primary/12 border-primary text-primary"
                : "bg-background border-input text-foreground hover:bg-muted"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="min-w-5 h-5 px-1 rounded-full bg-primary text-primary-foreground text-[11px] font-bold inline-flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Desktop Filter Controls */}
        <div className="hidden lg:flex items-center flex-wrap gap-2">
          <div className="w-[175px]">
            <select
              value={selectedPeriod}
              onChange={(e) => handlePeriodChange(e.target.value as ExpensePeriod)}
              aria-label="Filter by period"
              className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              {periodOptions.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-popover text-popover-foreground">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="w-[165px]">
            <select
              value={selectedCategory}
              onChange={(e) => handleCategoryChange(e.target.value)}
              aria-label="Filter by category"
              className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              <option value="all" className="bg-popover text-popover-foreground">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value} className="bg-popover text-popover-foreground">
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="w-[145px]">
            <select
              value={selectedMethod}
              onChange={(e) => handleMethodChange(e.target.value)}
              aria-label="Filter by payment method"
              className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              <option value="all" className="bg-popover text-popover-foreground">All Methods</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value} className="bg-popover text-popover-foreground">
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {branches.length > 1 && (
            <div className="w-[155px]">
              <select
                value={selectedBranchId}
                onChange={(e) => handleBranchChange(e.target.value)}
                aria-label="Filter by branch"
                className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
              >
                {canSelectAllBranches && (
                  <option value="all" className="bg-popover text-popover-foreground">
                    All Branches
                  </option>
                )}
                {branches.map((b) => (
                  <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedPeriod === "custom" && (
            <div className="flex items-center gap-1.5">
              <div className="w-[145px]">
                <input
                  type="date"
                  aria-label="Custom start date"
                  value={customStartDate}
                  onChange={(e) => {
                    setCustomStartDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                />
              </div>
              <span className="text-xs text-muted-foreground">–</span>
              <div className="w-[145px]">
                <input
                  type="date"
                  aria-label="Custom end date"
                  value={customEndDate}
                  onChange={(e) => {
                    setCustomEndDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                />
              </div>
            </div>
          )}

          <div className="ml-auto flex items-center gap-2">
            <div className="w-[205px]">
              <select
                value={sortBy}
                onChange={(e) => handleSortChange(e.target.value as ExpenseSortOption)}
                aria-label="Sort expenses"
                className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
              >
                <option value="date_desc" className="bg-popover text-popover-foreground">Expense Date (Newest)</option>
                <option value="date_asc" className="bg-popover text-popover-foreground">Expense Date (Oldest)</option>
                <option value="amount_desc" className="bg-popover text-popover-foreground">Amount (High to Low)</option>
                <option value="amount_asc" className="bg-popover text-popover-foreground">Amount (Low to High)</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="h-9 px-3 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Active Filter Chips */}
        {hasActiveFilters && (
          <div className="flex items-center gap-1.5 flex-wrap pt-2 text-xs text-muted-foreground border-t border-border/60">
            {selectedPeriod !== "all_time" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-muted border border-border text-foreground font-semibold">
                {activePeriodOption?.shortLabel || selectedPeriod}
                <button
                  type="button"
                  aria-label="Remove period filter"
                  onClick={() => handlePeriodChange("all_time")}
                  className="hover:text-destructive cursor-pointer ml-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
            {selectedCategory !== "all" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-muted border border-border text-foreground font-semibold">
                {getCategoryLabel(selectedCategory)}
                <button
                  type="button"
                  aria-label="Remove category filter"
                  onClick={() => handleCategoryChange("all")}
                  className="hover:text-destructive cursor-pointer ml-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
            {selectedMethod !== "all" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-muted border border-border text-foreground font-semibold">
                {getPaymentMethodLabel(selectedMethod)}
                <button
                  type="button"
                  aria-label="Remove payment method filter"
                  onClick={() => handleMethodChange("all")}
                  className="hover:text-destructive cursor-pointer ml-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
            {selectedBranchId !== "all" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-muted border border-border text-foreground font-semibold">
                {branches.find((b) => b.id === selectedBranchId)?.name || "Branch"}
                {canSelectAllBranches && (
                  <button
                    type="button"
                    aria-label="Remove branch filter"
                    onClick={() => handleBranchChange("all")}
                    className="hover:text-destructive cursor-pointer ml-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs text-primary hover:underline font-bold ml-1 cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        )}
      </div>

      {/* 4. Desktop (>= lg) Table */}
      <div className="hidden lg:block bg-card rounded-2xl border border-border shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border text-[11px] uppercase tracking-wider">
              <tr>
                <th className="py-3.5 pl-5 pr-3">Voucher</th>
                <th className="py-3.5 px-3">Date</th>
                <th className="py-3.5 px-3">Category</th>
                <th className="py-3.5 px-3">Description / Payee Note</th>
                {showBranchColumn && <th className="py-3.5 px-3">Branch</th>}
                <th className="py-3.5 px-3">Method</th>
                <th className="py-3.5 px-3 text-right">Amount</th>
                <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-foreground">
              {queryError ? (
                <tr>
                  <td colSpan={showBranchColumn ? 8 : 7} className="py-12 text-center text-destructive font-semibold">
                    Could not load expenses due to a query error.
                  </td>
                </tr>
              ) : paginatedExpenses.length === 0 ? (
                <tr>
                  <td
                    colSpan={showBranchColumn ? 8 : 7}
                    className="py-14 text-center text-muted-foreground"
                  >
                    <div className="space-y-2">
                      <p className="font-semibold text-foreground">
                        {initialExpenses.length === 0
                          ? "No expenses recorded yet."
                          : "No expenses match the selected filters."}
                      </p>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={handleResetFilters}
                          className="text-xs font-bold text-primary hover:underline cursor-pointer"
                        >
                          Reset all filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedExpenses.map((expense) => {
                  const branchName =
                    expense.branch_name || expense.branches?.name || "";
                  const voucherId = formatVoucherId(expense.id);
                  return (
                    <tr key={expense.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3.5 pl-5 pr-3">
                        <button
                          type="button"
                          onClick={() => setViewingExpense(expense)}
                          className="inline-flex items-center gap-2 font-mono font-bold text-foreground hover:text-primary transition-colors cursor-pointer"
                        >
                          <span>{voucherId}</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-3 font-medium text-muted-foreground whitespace-nowrap">
                        {formatDate(expense.expense_date)}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-bold text-[11px] border ${getCategoryBadgeClass(
                            expense.category
                          )}`}
                        >
                          {getCategoryLabel(expense.category)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 max-w-xs truncate text-muted-foreground">
                        {expense.description || "—"}
                      </td>
                      {showBranchColumn && (
                        <td className="py-3.5 px-3 text-muted-foreground font-medium truncate max-w-[140px]">
                          {branchName}
                        </td>
                      )}
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          {renderMethodIcon(expense.payment_method)}
                          {getPaymentMethodLabel(expense.payment_method)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right font-extrabold text-foreground whitespace-nowrap text-sm tabular-nums">
                        {formatINR(Number(expense.amount), Number(expense.amount) % 1 !== 0)}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingExpense(expense)}
                            aria-label={`View ${voucherId}`}
                            className="h-9 w-9 inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setEditingExpense(expense)}
                              aria-label={`Edit ${voucherId}`}
                              className="h-9 w-9 inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-colors cursor-pointer"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeletingExpense(expense)}
                              aria-label={`Delete ${voucherId}`}
                              className="h-9 w-9 inline-flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-xl transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Mobile (< lg) Compact Expense Cards */}
      <div className="lg:hidden space-y-2.5">
        {queryError ? (
          <div className="bg-card p-6 rounded-2xl border border-destructive/25 text-center text-xs text-destructive font-semibold">
            Could not load expenses due to a query error.
          </div>
        ) : paginatedExpenses.length === 0 ? (
          <div className="bg-card p-8 rounded-2xl border border-border text-center text-xs text-muted-foreground space-y-2">
            <p className="font-semibold text-foreground">
              {initialExpenses.length === 0
                ? "No expenses recorded yet."
                : "No expenses match the selected filters."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>
        ) : (
          paginatedExpenses.map((expense) => {
            const voucherId = formatVoucherId(expense.id);
            const Icon = getCategoryIcon(expense.category);
            const visuals = CATEGORY_VISUALS[expense.category] || CATEGORY_VISUALS.other;
            const isMenuOpen = openMenuId === expense.id;

            return (
              <div
                key={expense.id}
                className="bg-card border border-border rounded-2xl p-3.5 flex items-center justify-between gap-2.5 shadow-2xs relative"
              >
                <button
                  type="button"
                  onClick={() => setViewingExpense(expense)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${visuals.iconBg}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-bold text-foreground truncate">
                      {getCategoryLabel(expense.category)}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      <span className="font-mono">{voucherId}</span> •{" "}
                      {formatDate(expense.expense_date)} •{" "}
                      {getPaymentMethodLabel(expense.payment_method)}
                    </div>
                    {expense.description && (
                      <div className="text-xs text-muted-foreground mt-0.5 truncate">
                        {expense.description}
                      </div>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <div className="text-right">
                    <div className="text-sm font-extrabold text-foreground tabular-nums">
                      {formatINR(Number(expense.amount), Number(expense.amount) % 1 !== 0)}
                    </div>
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      aria-label={`Actions for ${voucherId}`}
                      aria-expanded={isMenuOpen}
                      onClick={() =>
                        setOpenMenuId((prev) => (prev === expense.id ? null : expense.id))
                      }
                      className="w-10 h-10 inline-flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <MoreHorizontal className="w-5 h-5" />
                    </button>

                    {isMenuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-20"
                          onClick={() => setOpenMenuId(null)}
                        />
                        <div className="absolute right-0 top-11 w-44 bg-popover text-popover-foreground border border-border rounded-2xl shadow-lg p-1.5 z-30 text-left text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setViewingExpense(expense);
                            }}
                            className="w-full h-10 flex items-center gap-2 px-3 rounded-xl hover:bg-muted cursor-pointer"
                          >
                            <Eye className="w-4 h-4 text-primary" />
                            <span>View Voucher</span>
                          </button>

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setEditingExpense(expense);
                              }}
                              className="w-full h-10 flex items-center gap-2 px-3 rounded-xl hover:bg-muted cursor-pointer"
                            >
                              <Edit2 className="w-4 h-4 text-foreground" />
                              <span>Edit Expense</span>
                            </button>
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setDeletingExpense(expense);
                              }}
                              className="w-full h-10 flex items-center gap-2 px-3 rounded-xl hover:bg-destructive/10 text-destructive cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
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
          })
        )}
      </div>

      {/* 6. Pagination Controls (Hidden when 0 records or only 1 page) */}
      {filteredCount > 0 && totalPages > 1 && (
        <div className="bg-card p-3.5 sm:p-4 rounded-2xl border border-border shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-muted-foreground">
          <div className="font-medium">
            Showing <strong className="text-foreground">{pageStart}</strong>–
            <strong className="text-foreground">{pageEnd}</strong> of{" "}
            <strong className="text-foreground">{filteredCount}</strong> expenses
          </div>

          <div className="flex items-center gap-1 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
              disabled={safePage <= 1}
              aria-label="Previous page"
              className="h-9 px-3 rounded-xl border border-border bg-background text-foreground font-semibold hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Prev</span>
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter(
                (p) =>
                  p === 1 || p === totalPages || (p >= safePage - 1 && p <= safePage + 1)
              )
              .map((p, idx, arr) => {
                const prev = arr[idx - 1];
                return (
                  <span key={p} className="flex items-center">
                    {prev && p - prev > 1 && (
                      <span className="px-1 text-muted-foreground">…</span>
                    )}
                    <button
                      type="button"
                      onClick={() => setCurrentPage(p)}
                      aria-current={safePage === p ? "page" : undefined}
                      className={`h-9 w-9 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        safePage === p
                          ? "bg-primary text-primary-foreground shadow-2xs"
                          : "border border-border bg-background text-foreground hover:bg-muted"
                      }`}
                    >
                      {p}
                    </button>
                  </span>
                );
              })}

            <button
              type="button"
              onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
              disabled={safePage >= totalPages}
              aria-label="Next page"
              className="h-9 px-3 rounded-xl border border-border bg-background text-foreground font-semibold hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Filter Bottom Sheet */}
      {mobileFilterOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-expense-filters-title"
          className="fixed inset-0 z-50 lg:hidden bg-black/60 backdrop-blur-xs flex items-end justify-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileFilterOpen(false);
          }}
        >
          <div className="w-full bg-card text-card-foreground rounded-t-3xl border-t border-border shadow-2xl max-h-[85dvh] flex flex-col">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-primary" />
                <h2 id="mobile-expense-filters-title" className="text-sm font-bold text-foreground">
                  Filter &amp; Sort Expenses
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close filters"
                onClick={() => setMobileFilterOpen(false)}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div>
                <label
                  htmlFor="mob-filter-period"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Reporting Period
                </label>
                <select
                  id="mob-filter-period"
                  value={selectedPeriod}
                  onChange={(e) => handlePeriodChange(e.target.value as ExpensePeriod)}
                  aria-label="Reporting Period"
                  className="w-full h-11 px-3 rounded-[10px] border border-input bg-input-bg text-base text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                >
                  {periodOptions.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-popover text-popover-foreground">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="mob-filter-category"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Category
                </label>
                <select
                  id="mob-filter-category"
                  value={selectedCategory}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  aria-label="Category"
                  className="w-full h-11 px-3 rounded-[10px] border border-input bg-input-bg text-base text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                >
                  <option value="all" className="bg-popover text-popover-foreground">All Categories</option>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value} className="bg-popover text-popover-foreground">
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="mob-filter-method"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Payment Method
                </label>
                <select
                  id="mob-filter-method"
                  value={selectedMethod}
                  onChange={(e) => handleMethodChange(e.target.value)}
                  aria-label="Payment Method"
                  className="w-full h-11 px-3 rounded-[10px] border border-input bg-input-bg text-base text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                >
                  <option value="all" className="bg-popover text-popover-foreground">All Methods</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value} className="bg-popover text-popover-foreground">
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {branches.length > 1 && (
                <div>
                  <label
                    htmlFor="mob-filter-branch"
                    className="block text-xs font-semibold text-foreground mb-1.5"
                  >
                    Branch
                  </label>
                  <select
                    id="mob-filter-branch"
                    value={selectedBranchId}
                    onChange={(e) => handleBranchChange(e.target.value)}
                    aria-label="Branch"
                    className="w-full h-11 px-3 rounded-[10px] border border-input bg-input-bg text-base text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    {canSelectAllBranches && (
                      <option value="all" className="bg-popover text-popover-foreground">
                        All Branches
                      </option>
                    )}
                    {branches.map((b) => (
                      <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedPeriod === "custom" && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="mob-filter-start"
                      className="block text-xs font-semibold text-foreground mb-1"
                    >
                      From
                    </label>
                    <input
                      id="mob-filter-start"
                      type="date"
                      value={customStartDate}
                      onChange={(e) => {
                        setCustomStartDate(e.target.value);
                        setCurrentPage(1);
                      }}
                      aria-label="From date"
                      className="w-full h-11 px-3 rounded-[10px] border border-input bg-input-bg text-base text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="mob-filter-end"
                      className="block text-xs font-semibold text-foreground mb-1"
                    >
                      To
                    </label>
                    <input
                      id="mob-filter-end"
                      type="date"
                      value={customEndDate}
                      onChange={(e) => {
                        setCustomEndDate(e.target.value);
                        setCurrentPage(1);
                      }}
                      aria-label="To date"
                      className="w-full h-11 px-3 rounded-[10px] border border-input bg-input-bg text-base text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="mob-filter-sort"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Sort By
                </label>
                <select
                  id="mob-filter-sort"
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value as ExpenseSortOption)}
                  aria-label="Sort By"
                  className="w-full h-11 px-3 rounded-[10px] border border-input bg-input-bg text-base text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                >
                  <option value="date_desc" className="bg-popover text-popover-foreground">Expense Date (Newest)</option>
                  <option value="date_asc" className="bg-popover text-popover-foreground">Expense Date (Oldest)</option>
                  <option value="amount_desc" className="bg-popover text-popover-foreground">Amount (High to Low)</option>
                  <option value="amount_asc" className="bg-popover text-popover-foreground">Amount (Low to High)</option>
                </select>
              </div>
            </div>

            <div className="px-5 py-3.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t border-border flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  handleResetFilters();
                  setMobileFilterOpen(false);
                }}
                className="flex-1 h-11 rounded-xl border border-border bg-background text-sm font-semibold text-foreground cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="flex-1 h-11 rounded-xl bg-primary text-primary-foreground text-sm font-bold cursor-pointer"
              >
                Apply Filters
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. Shared Expense Dialogs (05-C, Voucher, 05-D, 05-E) */}
      <RecordExpenseModal
        gymId={gymId}
        branches={branches}
        selectedBranchId={activeCreateBranchContext}
        isOpen={isRecordOpen}
        onClose={() => setIsRecordOpen(false)}
      />

      <ViewExpenseModal
        expense={viewingExpense}
        isOpen={Boolean(viewingExpense)}
        showBranch={showBranchColumn}
        onClose={() => setViewingExpense(null)}
        onEdit={canManage ? (exp) => setEditingExpense(exp) : undefined}
      />

      <EditExpenseModal
        gymId={gymId}
        expense={editingExpense}
        branches={branches}
        isOpen={Boolean(editingExpense)}
        onClose={() => setEditingExpense(null)}
      />

      <DeleteExpenseModal
        gymId={gymId}
        expense={deletingExpense}
        isOpen={Boolean(deletingExpense)}
        showBranch={showBranchColumn}
        canDelete={canDelete}
        onClose={() => setDeletingExpense(null)}
      />
    </div>
  );
}
