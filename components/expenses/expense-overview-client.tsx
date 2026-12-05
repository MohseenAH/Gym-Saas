"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import {
  Wallet,
  Calendar,
  Building2,
  ChevronRight,
  MoreVertical,
  Eye,
  Edit2,
  Trash2,
  FileBarChart2,
  Bookmark,
  Home,
  Zap,
  Users,
  Dumbbell,
  Wrench,
  Megaphone,
  Receipt,
  CreditCard,
  X,
  Plus,
  AlertCircle,
  ArrowRight,
  Hash,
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
} from "@/components/expenses/expense-modals";
import {
  ExpenseTrendChart,
  ExpenseCategoryDonutChart,
} from "@/components/expenses/expense-charts";
import {
  type ExpensePeriod,
  CATEGORY_VISUALS,
  resolveCoverageStartDate,
  getExpensePeriodOptions,
  filterExpensesByPeriod,
  buildExpenseTrendBuckets,
  buildCategoryBreakdown,
  formatINR,
} from "@/lib/expenses/expense-analytics";
import { formatDate } from "@/lib/utils";

interface ExpenseOverviewClientProps {
  gymId: string;
  branches: { id: string; name: string }[];
  selectedBranchId?: string | null;
  initialExpenses: ExpenseItem[];
  canManage: boolean;
  canDelete?: boolean;
  todayStr: string;
  gymCreatedDate?: string | null;
  queryError?: string | null;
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

function getGroupingLabel(period: ExpensePeriod): string {
  if (period === "today" || period === "yesterday") return "Daily business date";
  if (period === "this_month" || period === "last_month") return "Daily spend";
  if (period === "last_3_months") return "Weekly spend";
  return "Monthly spend";
}

export function ExpenseOverviewClient({
  gymId,
  branches,
  selectedBranchId: initialSelectedBranchId,
  initialExpenses,
  canManage,
  canDelete = false,
  todayStr,
  gymCreatedDate = null,
  queryError = null,
}: ExpenseOverviewClientProps) {
  const [period, setPeriod] = useState<ExpensePeriod>("this_month");
  const [selectedBranchId, setSelectedBranchId] = useState<string>("all");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Modals
  const [isRecordOpen, setIsRecordOpen] = useState(false);
  const [viewingExpense, setViewingExpense] = useState<ExpenseItem | null>(null);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<ExpenseItem | null>(null);
  const [isCategoriesModalOpen, setIsCategoriesModalOpen] = useState(false);

  // 1. Authorized branch scope
  const branchExpenses = useMemo(() => {
    if (selectedBranchId === "all") return initialExpenses;
    return initialExpenses.filter((e) => e.branch_id === selectedBranchId);
  }, [initialExpenses, selectedBranchId]);

  // 2. Historical reporting coverage & period options
  const coverageStartDate = useMemo(
    () => resolveCoverageStartDate(branchExpenses, gymCreatedDate, todayStr),
    [branchExpenses, gymCreatedDate, todayStr]
  );

  const periodOptions = useMemo(() => {
    const all = getExpensePeriodOptions(todayStr, coverageStartDate, branchExpenses);
    return all.filter((opt) => opt.hasCoverage);
  }, [todayStr, coverageStartDate, branchExpenses]);

  const activePeriodOption = useMemo(() => {
    return (
      periodOptions.find((o) => o.value === period) ||
      periodOptions.find((o) => o.value === "this_month") ||
      periodOptions[0]
    );
  }, [periodOptions, period]);

  // 3. Period-filtered expenses (drives BOTH KPIs, BOTH graphs, and Recent Expenses)
  const periodExpenses = useMemo(() => {
    if (!activePeriodOption) return branchExpenses;
    return filterExpensesByPeriod(branchExpenses, activePeriodOption);
  }, [branchExpenses, activePeriodOption]);

  // 4. Reconciled KPI totals & optional meaningful prior comparison
  const { totalExpenses, expenseCount, comparisonBadge } = useMemo(() => {
    const sum = periodExpenses.reduce((acc, e) => acc + Number(e.amount), 0);
    const roundedSum = Math.round(sum * 100) / 100;

    let badge: { label: string; isDecrease: boolean } | null = null;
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
        const diff = roundedSum - priorSum;
        const pct = Math.round((diff / priorSum) * 100);
        badge = {
          label: `${pct > 0 ? "+" : ""}${pct}% ${activePeriodOption.priorLabel}`,
          isDecrease: diff <= 0,
        };
      }
    }

    return {
      totalExpenses: roundedSum,
      expenseCount: periodExpenses.length,
      comparisonBadge: badge,
    };
  }, [periodExpenses, activePeriodOption, branchExpenses]);

  // 5. Trend & Category breakdown datasets
  const trendBuckets = useMemo(() => {
    if (!activePeriodOption) return [];
    return buildExpenseTrendBuckets(periodExpenses, activePeriodOption, coverageStartDate);
  }, [periodExpenses, activePeriodOption, coverageStartDate]);

  const categoryBreakdown = useMemo(
    () => buildCategoryBreakdown(periodExpenses),
    [periodExpenses]
  );

  // 6. Recent Expenses (latest 6 matching selected period & branch)
  const recentExpenses = useMemo(() => periodExpenses.slice(0, 6), [periodExpenses]);

  const activePeriodLabel = activePeriodOption?.label || "This Month";
  const viewAllHref = `/app/${gymId}/expenses/all?period=${encodeURIComponent(
    activePeriodOption?.value || "this_month"
  )}`;

  return (
    <div className="space-y-4 sm:space-y-5 text-foreground">
      {/* 1. Compact Page Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <h1 className="text-lg sm:text-2xl font-black tracking-tight text-foreground truncate">
            Expenses
          </h1>
        </div>

        {/* Desktop Add Expense CTA */}
        {canManage && (
          <button
            type="button"
            onClick={() => setIsRecordOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-xs hover:opacity-95 transition-opacity shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Expense</span>
          </button>
        )}
      </div>

      {/* Query Error State */}
      {queryError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-semibold flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Unable to load expenses: {queryError}</span>
        </div>
      )}

      {/* 2. Shared Reporting Period Selector (+ Mobile Add Expense + Multi-branch selector) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 sm:flex-none min-w-0">
            <Calendar className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={activePeriodOption?.value || "this_month"}
              onChange={(e) => setPeriod(e.target.value as ExpensePeriod)}
              aria-label="Select reporting period"
              className="w-full sm:w-auto h-10 pl-8 pr-8 rounded-xl bg-card border border-border text-xs font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/35 cursor-pointer"
            >
              {periodOptions.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-popover text-popover-foreground">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {branches.length > 1 && (
            <div className="relative shrink-0">
              <Building2 className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                aria-label="Filter by branch"
                className="h-10 pl-8 pr-7 rounded-xl bg-card border border-border text-xs font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/35 cursor-pointer"
              >
                <option value="all" className="bg-popover text-popover-foreground">
                  All Branches
                </option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Mobile Add Expense CTA */}
        {canManage && (
          <button
            type="button"
            onClick={() => setIsRecordOpen(true)}
            className="sm:hidden inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-xs hover:opacity-95 transition-opacity shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Expense</span>
          </button>
        )}
      </div>

      {/* 3. Two Compact KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        <KpiCard
          expenseCompact
          label="Total Expenses"
          value={formatINR(totalExpenses, totalExpenses % 1 !== 0)}
          variant="slate"
          icon={<Wallet className="w-4 h-4" />}
          trend={
            comparisonBadge ? (
              <span
                className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  comparisonBadge.isDecrease
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                    : "bg-rose-500/12 text-rose-700 dark:text-rose-400"
                }`}
              >
                {comparisonBadge.label}
              </span>
            ) : undefined
          }
          subtext={!comparisonBadge ? activePeriodOption?.shortLabel : undefined}
        />

        <KpiCard
          expenseCompact
          label="Number of Expenses"
          value={expenseCount}
          variant="slate"
          icon={<Receipt className="w-4 h-4" />}
          subtext={expenseCount === 1 ? "1 voucher" : `${expenseCount} vouchers`}
        />
      </div>

      {/* 4. Exactly Two Graph Panels (Side-by-side on Desktop, Stacked on Mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7">
          <ExpenseTrendChart
            buckets={trendBuckets}
            periodLabel={activePeriodLabel}
            groupingLabel={getGroupingLabel(activePeriodOption?.value || "this_month")}
            error={queryError}
          />
        </div>

        <div className="lg:col-span-5">
          <ExpenseCategoryDonutChart
            total={categoryBreakdown.total}
            items={categoryBreakdown.items}
            periodLabel={activePeriodLabel}
            error={queryError}
          />
        </div>
      </div>

      {/* 5. Compact Management Shortcuts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
        <Link
          href={`/app/${gymId}/reports/financial`}
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-border bg-card hover:border-primary/40 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-8 w-8 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <FileBarChart2 className="w-4 h-4" />
            </div>
            <span className="text-xs sm:text-sm font-bold text-foreground truncate">
              Expense Reports
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </Link>

        <button
          type="button"
          onClick={() => setIsCategoriesModalOpen(true)}
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-border bg-card hover:border-primary/40 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-8 w-8 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <Bookmark className="w-4 h-4" />
            </div>
            <span className="text-xs sm:text-sm font-bold text-foreground truncate">
              Manage Categories
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </button>
      </div>

      {/* 6. Recent Expenses Section */}
      <div className="bg-card rounded-2xl sm:rounded-3xl border border-border shadow-2xs p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-foreground truncate">
              Recent Expenses
            </h2>
            <p className="text-xs text-muted-foreground truncate">
              Latest records for {activePeriodLabel}
            </p>
          </div>
          <Link
            href={viewAllHref}
            className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline shrink-0"
          >
            <span>View All Expenses</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {queryError ? (
          <div className="py-8 text-center text-xs text-destructive">
            Failed to load recent expenses.
          </div>
        ) : recentExpenses.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground rounded-2xl bg-muted/20 border border-dashed border-border">
            <p className="font-semibold text-foreground">
              No expenses recorded for {activePeriodLabel.toLowerCase()}.
            </p>
            {canManage && (
              <button
                type="button"
                onClick={() => setIsRecordOpen(true)}
                className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add your first expense</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-border/70">
            {recentExpenses.map((exp) => {
              const Icon = getCategoryIcon(exp.category);
              const colors = CATEGORY_VISUALS[exp.category] || CATEGORY_VISUALS.other;
              const label = getCategoryLabel(exp.category);
              const voucherId = formatVoucherId(exp.id);

              return (
                <div
                  key={exp.id}
                  className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  {/* Left: Icon + Title / Category + Voucher */}
                  <button
                    type="button"
                    onClick={() => setViewingExpense(exp)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    <div
                      className={`h-9 w-9 sm:h-10 sm:w-10 rounded-xl flex items-center justify-center shrink-0 ${colors.iconBg}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-foreground truncate group-hover:text-primary transition-colors">
                        {exp.description || label}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate flex items-center gap-1.5">
                        <span className="font-mono">{voucherId}</span>
                        <span>·</span>
                        <span>{formatDate(exp.expense_date)}</span>
                        <span className="hidden sm:inline">· {getPaymentMethodLabel(exp.payment_method)}</span>
                      </div>
                    </div>
                  </button>

                  {/* Desktop middle columns */}
                  <div className="hidden md:flex items-center gap-4 shrink-0 text-xs">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getCategoryBadgeClass(
                        exp.category
                      )}`}
                    >
                      {label}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium w-28">
                      <CreditCard className="w-3.5 h-3.5 shrink-0" />
                      {getPaymentMethodLabel(exp.payment_method)}
                    </span>
                  </div>

                  {/* Right: Amount + Action Menu */}
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs sm:text-sm font-extrabold text-foreground tabular-nums">
                      {formatINR(Number(exp.amount), Number(exp.amount) % 1 !== 0)}
                    </span>

                    <div className="relative">
                      <button
                        type="button"
                        aria-label={`Actions for ${voucherId}`}
                        aria-expanded={openMenuId === exp.id}
                        onClick={() =>
                          setOpenMenuId((prev) => (prev === exp.id ? null : exp.id))
                        }
                        className="h-9 w-9 inline-flex items-center justify-center rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {openMenuId === exp.id && (
                        <>
                          <div
                            className="fixed inset-0 z-20"
                            onClick={() => setOpenMenuId(null)}
                          />
                          <div className="absolute right-0 top-10 w-44 bg-popover text-popover-foreground border border-border rounded-2xl shadow-lg p-1.5 z-30 text-xs font-semibold">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setViewingExpense(exp);
                              }}
                              className="w-full h-9 flex items-center gap-2 px-3 rounded-xl hover:bg-muted cursor-pointer"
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
                                className="w-full h-9 flex items-center gap-2 px-3 rounded-xl hover:bg-muted cursor-pointer"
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
                                className="w-full h-9 flex items-center gap-2 px-3 rounded-xl hover:bg-destructive/10 text-destructive cursor-pointer"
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

      {/* Categories Info Modal (honest built-in categories dialog) */}
      {isCategoriesModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="expense-categories-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCategoriesModalOpen(false);
          }}
        >
          <div className="bg-card text-card-foreground rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-border">
            <div className="flex items-center justify-between pb-3.5 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-primary/12 text-primary">
                  <Bookmark className="w-4 h-4" />
                </div>
                <h3 id="expense-categories-title" className="text-sm font-black text-foreground">
                  Expense Categories
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close categories dialog"
                onClick={() => setIsCategoriesModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mt-3 leading-relaxed">
              Expense categories are system-defined across GymApra to keep reporting consistent.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {EXPENSE_CATEGORIES.map((c) => (
                <span
                  key={c.value}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${getCategoryBadgeClass(
                    c.value
                  )}`}
                >
                  <Hash className="w-3 h-3 opacity-70" />
                  {c.label}
                </span>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setIsCategoriesModalOpen(false)}
                className="h-9 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals (05-C, 05-D, 05-E, Voucher) */}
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
