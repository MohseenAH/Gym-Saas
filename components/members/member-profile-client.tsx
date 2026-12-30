"use client";

import { useMemo, useState, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Check,
  Clock,
  Dumbbell,
  FileText,
  IndianRupee,
  Loader2,
  MapPin,
  Moon,
  Receipt,
  RefreshCw,
  Sun,
  Sunrise,
  Wallet,
} from "lucide-react";
import {
  computeRecentWorkoutCounts,
  computeUsualVisitPeriod,
  formatAttendanceTimeIST,
  formatCheckInMethod,
  formatRelativeVisitDateIST,
  getVisitPeriodIST,
  shiftISTDateString,
  type VisitPeriod,
} from "@/lib/attendance-utils";
import { formatDisplayDate, type MemberGender } from "@/lib/member-form-utils";
import { EditMemberModal } from "@/components/members/edit-member-modal";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import {
  RenewMembershipModal,
  MembershipPlanOption,
} from "@/components/members/renew-membership-modal";
import {
  AssignMembershipModal,
  buildMemberAssignmentEligibilityMap,
  getMemberAssignmentEligibility,
} from "@/components/memberships/assign-membership-modal";
import { ReceiptModal, ReceiptData } from "@/components/payments/receipt-modal";
import { FormField } from "@/components/ui/form-field";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import { GraceOverrideDialog } from "@/components/attendance/attendance-dialogs";
import { performManualCheckIn } from "@/lib/attendance/manual-checkin-client";
import { recordPaymentAction } from "@/lib/actions/payments";
import { getStatusBadgeClass, formatDate } from "@/lib/utils";
import {
  MemberProfileHeroAndTabs,
  type MemberProfileTab,
} from "@/components/members/member-profile-sections";
import {
  AdditionalInformationCard,
  AttendanceSummaryCard,
  MembershipSummaryCard,
  PaymentSummaryCard,
  type ProfileBadgeInfo,
} from "@/components/members/member-profile-overview-cards";

export interface MemberProfileClientProps {
  gymId: string;
  gymName: string;
  gymPhone?: string;
  todayStr: string;
  permissions: {
    canManageMembers: boolean;
    canRecordPayments: boolean;
    canRecordAttendance: boolean;
    canOverrideAttendance?: boolean;
  };
  member: {
    id: string;
    fullName: string;
    phone: string;
    email?: string | null;
    avatarUrl?: string | null;
    branchId: string;
    branchName: string;
    status: "active" | "inactive" | "suspended";
    notes?: string | null;
    createdAt: string;
    joiningDate?: string | null;
    importedAt?: string | null;
    gender?: MemberGender | null;
    dateOfBirth?: string | null;
    address?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    extendedProfileSupported?: boolean;
    userId?: string | null;
  };
  branches: { id: string; name: string }[];
  plans: MembershipPlanOption[];
  activeMembership: {
    id: string;
    planId?: string;
    planName: string;
    planPrice: number;
    durationDays?: number;
    startDate: string;
    endDate: string;
    status: string;
    daysLeft: number;
    isUpcoming?: boolean;
    daysUntilStart?: number;
  } | null;
  memberships: {
    id: string;
    planId?: string;
    planName: string;
    planPrice: number;
    agreedFee?: number | null;
    currentDue?: number | null;
    isImported?: boolean;
    openingPaidAmount?: number | null;
    durationDays?: number;
    startDate: string;
    endDate: string;
    status: string;
    notes?: string | null;
    createdAt: string;
  }[];
  payments: {
    id: string;
    membershipId?: string | null;
    amount: number;
    paymentMethod: string;
    paymentStatus: string;
    paymentDate: string;
    notes?: string | null;
    createdAt?: string;
  }[];
  attendance: {
    id: string;
    checkInDate: string;
    checkInTime: string;
    checkInMethod: string;
    branchName?: string;
  }[];
  totalPaid: number | null;
  outstandingDues: number;
  isBalanceKnown?: boolean;
  financialReadError?: boolean;
  totalWorkouts: number;
  currentMonthAttendance: number;
}

function getMembershipBadgeInfo(
  memberStatus: string,
  activeMembership: MemberProfileClientProps["activeMembership"],
  memberships: MemberProfileClientProps["memberships"]
): ProfileBadgeInfo {
  if (memberStatus === "suspended") {
    return {
      label: "Suspended",
      className:
        "bg-destructive-bg text-destructive-foreground border-destructive-border",
      isTrial: false,
      isExpired: false,
      isUnassigned: false,
    };
  }
  if (memberStatus === "inactive") {
    return {
      label: "Inactive",
      className: "bg-muted text-muted-foreground border-border",
      isTrial: false,
      isExpired: false,
      isUnassigned: false,
    };
  }
  if (activeMembership) {
    const isTrial = activeMembership.planName.toLowerCase().includes("trial");
    if (activeMembership.isUpcoming) {
      return {
        label: "Upcoming",
        className: "bg-info-bg text-info-foreground border-info-border",
        isTrial,
        isExpired: false,
        isUnassigned: false,
      };
    }
    if (activeMembership.daysLeft < 0) {
      return {
        label: "Expired",
        className:
          "bg-destructive-bg text-destructive-foreground border-destructive-border",
        isTrial,
        isExpired: true,
        isUnassigned: false,
      };
    }
    if (isTrial) {
      return {
        label: "Trial",
        className: "bg-info-bg text-info-foreground border-info-border",
        isTrial: true,
        isExpired: false,
        isUnassigned: false,
      };
    }
    if (activeMembership.daysLeft <= 7) {
      return {
        label: "Expiring Soon",
        className:
          "bg-warning-bg text-warning-foreground border-warning-border",
        isTrial: false,
        isExpired: false,
        isUnassigned: false,
      };
    }
    return {
      label: "Active",
      className:
        "bg-success-bg text-success-foreground border-success-border",
      isTrial: false,
      isExpired: false,
      isUnassigned: false,
    };
  }
  if (memberships.length > 0) {
    return {
      label: "Expired",
      className:
        "bg-destructive-bg text-destructive-foreground border-destructive-border",
      isTrial: false,
      isExpired: true,
      isUnassigned: false,
    };
  }
  return {
    label: "Unassigned",
    className: "bg-muted text-muted-foreground border-border",
    isTrial: false,
    isExpired: false,
    isUnassigned: true,
  };
}

function formatPaymentMethodLabel(method: string): string {
  const normalized = method.trim().toLowerCase();
  switch (normalized) {
    case "upi":
      return "UPI";
    case "cash":
      return "Cash";
    case "card":
      return "Card";
    case "bank_transfer":
      return "Bank transfer";
    case "cheque":
      return "Cheque";
    default:
      return method ? method.replace(/_/g, " ") : "Other";
  }
}

export function MemberProfileClient({
  gymId,
  gymName,
  gymPhone,
  todayStr,
  permissions,
  member,
  branches,
  plans,
  activeMembership,
  memberships,
  payments,
  attendance,
  totalPaid,
  outstandingDues,
  isBalanceKnown = true,
  financialReadError = false,
  totalWorkouts,
  currentMonthAttendance,
}: MemberProfileClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<MemberProfileTab>("overview");
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [isRenewOpen, setIsRenewOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<ReceiptData | null>(
    null
  );
  const [copiedDetails, setCopiedDetails] = useState(false);
  const [attendancePeriodFilter, setAttendancePeriodFilter] = useState<
    "all" | VisitPeriod
  >("all");

  // Check-in feedback state + local confirmation overlay (avoids full-page router.refresh)
  const [checkInLoading, setCheckInLoading] = useState(false);
  const [graceOpen, setGraceOpen] = useState(false);
  const checkInLoadingRef = useRef(false);
  const [addedTodayAttendance, setAddedTodayAttendance] = useState<
    MemberProfileClientProps["attendance"][number] | null
  >(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
    canOverride?: boolean;
  } | null>(null);

  // Quick Record Payment Modal state
  const [payAmount, setPayAmount] = useState(
    outstandingDues > 0 ? String(outstandingDues) : ""
  );
  const [payMethod, setPayMethod] = useState<
    "cash" | "upi" | "card" | "bank_transfer" | "cheque" | "other"
  >("upi");
  const [payDate, setPayDate] = useState(todayStr);
  const [payNotes, setPayNotes] = useState("");
  const [payLoading, setPayLoading] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const paymentIdemKeyRef = useRef<string | null>(null);
  const paymentIdemDraftRef = useRef<string | null>(null);

  const isMultiBranch = branches.length > 1;
  const cleanPhone = (member.phone || "").replace(/\D/g, "");
  const hasPhone = cleanPhone.length >= 7;
  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const waDirectUrl = hasPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(
        `Hello ${member.fullName}! This is ${gymName}.`
      )}`
    : "#";
  const telUrl = hasPhone ? `tel:${cleanPhone}` : "#";

  const badgeInfo = getMembershipBadgeInfo(
    member.status,
    activeMembership,
    memberships
  );

  // Confirmed payments only for "last payment" summary
  const confirmedPayments = payments.filter(
    (p) => p.paymentStatus === "paid" || p.paymentStatus === "partial"
  );
  const lastPayment = confirmedPayments[0] || null;

  const effectiveAttendance = useMemo(() => {
    if (!addedTodayAttendance) return attendance;
    const alreadyExists = attendance.some(
      (a) => a.id === addedTodayAttendance.id || a.checkInDate === addedTodayAttendance.checkInDate
    );
    return alreadyExists ? attendance : [addedTodayAttendance, ...attendance];
  }, [attendance, addedTodayAttendance]);

  const newlyAddedVisitCount = useMemo(() => {
    if (!addedTodayAttendance) return 0;
    const alreadyExists = attendance.some(
      (a) => a.id === addedTodayAttendance.id || a.checkInDate === addedTodayAttendance.checkInDate
    );
    return alreadyExists ? 0 : 1;
  }, [attendance, addedTodayAttendance]);

  const effectiveMonthAttendance = currentMonthAttendance + newlyAddedVisitCount;
  const effectiveTotalWorkouts = totalWorkouts + newlyAddedVisitCount;

  // Attendance insights derived strictly from loaded recent visits (max 50 rows)
  const usualVisitSummary = computeUsualVisitPeriod(
    effectiveAttendance.map((att) => att.checkInTime)
  );
  const recentWorkoutCounts = computeRecentWorkoutCounts(
    effectiveAttendance.map((att) => att.checkInDate),
    todayStr
  );
  const lastVisitLabel = effectiveAttendance[0]?.checkInDate
    ? formatRelativeVisitDateIST(effectiveAttendance[0].checkInDate, todayStr)
    : "Never visited";
  const filteredAttendance =
    attendancePeriodFilter === "all"
      ? effectiveAttendance
      : effectiveAttendance.filter(
          (att) => getVisitPeriodIST(att.checkInTime) === attendancePeriodFilter
        );

  // Last 7 days ending todayStr (IST) for visual strip
  const visitedDates = new Set(effectiveAttendance.map((a) => a.checkInDate));
  const isCheckedInToday =
    visitedDates.has(todayStr) || Boolean(addedTodayAttendance);
  const sevenDayStrip = Array.from({ length: 7 }, (_, idx) => {
    const dateStr = shiftISTDateString(todayStr, -6 + idx);
    const dayNum = Number.parseInt(dateStr.slice(8, 10), 10);
    return {
      dateStr,
      dayNum: Number.isNaN(dayNum) ? dateStr : String(dayNum),
      visited: visitedDates.has(dateStr),
    };
  });

  // Never apply a known renewal balance to an unknown historical contract.
  const currentContract = memberships.find((m) => m.id === activeMembership?.id);
  const hasUnknownBalanceContract = memberships.some(
    (m) => m.currentDue === null || m.currentDue === undefined
  );
  const hasUnpaidKnownContract = memberships.some(
    (m) => typeof m.currentDue === "number" && m.currentDue > 0
  );
  const isMembershipSettled =
    Boolean(currentContract || memberships.length > 0) &&
    isBalanceKnown &&
    outstandingDues <= 0 &&
    !hasUnpaidKnownContract &&
    !hasUnknownBalanceContract;
  const paymentTarget =
    (currentContract?.currentDue ?? 0) > 0
      ? currentContract
      : memberships.find((m) => (m.currentDue ?? 0) > 0) ??
        currentContract ?? memberships.find((m) => m.status === "expired");
  const paymentTargetMembershipId = paymentTarget?.id ?? null;
  const paymentTargetDue =
    paymentTarget &&
    typeof paymentTarget.currentDue === "number" &&
    Number.isFinite(paymentTarget.currentDue)
      ? paymentTarget.currentDue
      : null;
  const isPaymentTargetUnknown = Boolean(
    !financialReadError &&
      !isMembershipSettled &&
      paymentTarget &&
      paymentTargetDue === null
  );
  const isPaymentBlocked =
    financialReadError || isPaymentTargetUnknown || (!isMembershipSettled && !paymentTargetMembershipId);

  const assignmentEligibilityByMemberId = useMemo(
    () =>
      buildMemberAssignmentEligibilityMap(
        memberships.map((m) => ({
          memberId: member.id,
          status: (m.status === "expired" || m.status === "frozen" || m.status === "cancelled"
            ? m.status
            : "active") as "active" | "expired" | "frozen" | "cancelled",
          isUpcoming: m.status === "active" && m.startDate > todayStr,
        }))
      ),
    [memberships, member.id, todayStr]
  );

  const isEligibleForAssign = getMemberAssignmentEligibility(
    member.id,
    assignmentEligibilityByMemberId
  ).eligible;

  function handleOpenRenewOrAssign() {
    if (isEligibleForAssign) {
      setIsAssignOpen(true);
    } else {
      setIsRenewOpen(true);
    }
  }

  function copyMemberDetails() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      const summaryLines = [
        `Name: ${member.fullName}`,
        `Phone: ${member.phone}`,
        `Email: ${member.email || "Not provided"}`,
        isMultiBranch ? `Branch: ${member.branchName}` : null,
        `Active Plan: ${activeMembership ? activeMembership.planName : "None"}`,
        `Balance Due: ${
          totalPaid === null ? "Unavailable" : !isBalanceKnown
            ? "Not recorded"
            : `₹${outstandingDues.toLocaleString("en-IN")}`
        }`,
      ]
        .filter(Boolean)
        .join("\n");
      navigator.clipboard.writeText(summaryLines);
      setCopiedDetails(true);
      setTimeout(() => setCopiedDetails(false), 1800);
    }
  }

  async function handleMarkAttendance(isOverride = false, overrideReason?: string) {
    if (isOverride && !permissions.canOverrideAttendance) return;
    if (checkInLoadingRef.current || checkInLoading) return;
    checkInLoadingRef.current = true;
    setCheckInLoading(true);
    setActionFeedback(null);
    try {
      const res = await performManualCheckIn({
        gymId,
        branchId: member.branchId,
        memberId: member.id,
        isOverride,
        overrideReason,
      });
      if (res.success) {
        setGraceOpen(false);
        const resolvedId = res.checkInId || `checkin-${member.id}-${todayStr}`;
        const resolvedTime = res.checkInTime || new Date().toISOString();
        setAddedTodayAttendance({
          id: resolvedId,
          checkInDate: todayStr,
          checkInTime: resolvedTime,
          checkInMethod: "staff_manual",
          branchName: member.branchName,
        });
        setActionFeedback({
          type: "success",
          message: res.alreadyCheckedIn
            ? "Member is already checked in for today."
            : "Attendance marked successfully for today.",
        });
      } else {
        setActionFeedback({
          type: "error",
          message: res.error || "Could not mark attendance.",
          canOverride: Boolean(
            res.isExpired && !res.isUpcoming && !isOverride && permissions.canOverrideAttendance
          ),
        });
      }
    } catch {
      setActionFeedback({
        type: "error",
        message: "Failed to mark attendance.",
      });
    } finally {
      checkInLoadingRef.current = false;
      setCheckInLoading(false);
    }
  }

  function openPaymentModal() {
    paymentIdemKeyRef.current = null;
    paymentIdemDraftRef.current = null;
    setPayError(null);
    setPayAmount(isBalanceKnown && paymentTarget?.currentDue ? String(paymentTarget.currentDue) : "");
    setPayDate(todayStr);
    setIsPaymentModalOpen(true);
  }

  async function handleQuickPaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (payLoading) return;
    setPayError(null);
    if (financialReadError) {
      setPayError("Financial records could not be verified. Retry before recording a payment.");
      return;
    }
    if (isMembershipSettled) {
      setPayError(
        "This member has Rs. 0 outstanding balance on their current membership. Renew or assign a new membership to collect a new fee."
      );
      return;
    }
    if (!paymentTargetMembershipId || paymentTargetDue === null) {
      setPayError(
        "This contract has an unconfirmed opening balance and cannot accept direct payments until it is confirmed."
      );
      return;
    }
    const numAmount = parseFloat(payAmount);
    if (Number.isNaN(numAmount) || numAmount <= 0) {
      setPayError("Please enter a valid positive amount.");
      return;
    }
    if (paymentTargetDue > 0 && numAmount > paymentTargetDue + 0.001) {
      setPayError(
        `Amount cannot exceed the current balance due of ₹${paymentTargetDue.toLocaleString("en-IN")}.`
      );
      return;
    }

    const draftSignature = `${member.id}|${paymentTargetMembershipId || ""}|${numAmount}|${payMethod}|${payDate}|${payNotes.trim()}`;
    if (!paymentIdemKeyRef.current || paymentIdemDraftRef.current !== draftSignature) {
      paymentIdemKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      paymentIdemDraftRef.current = draftSignature;
    }

    setPayLoading(true);
    try {
      const res = await recordPaymentAction({
        gymId,
        branchId: member.branchId,
        memberId: member.id,
        membershipId: paymentTargetMembershipId,
        amount: numAmount,
        paymentMethod: payMethod,
        paymentDate: payDate,
        paymentStatus: "paid",
        notes: payNotes.trim() || null,
        idempotencyKey: paymentIdemKeyRef.current,
      });

      if (!res || !res.success) {
        setPayError(res?.error || "Failed to record payment.");
        setPayLoading(false);
        return;
      }

      paymentIdemKeyRef.current = null;
      paymentIdemDraftRef.current = null;
      setPayLoading(false);
      setIsPaymentModalOpen(false);
      setPayNotes("");
      setActionFeedback({
        type: "success",
        message: `Payment of ₹${numAmount.toLocaleString("en-IN")} recorded.`,
      });
      startTransition(() => router.refresh());
    } catch (err) {
      setPayError(
        err instanceof Error ? err.message : "Failed to record payment."
      );
      setPayLoading(false);
    }
  }

  function openReceipt(p: (typeof payments)[0]) {
    const contract = memberships.find((m) => m.id === p.membershipId);
    const receiptData: ReceiptData = {
      id: p.id,
      gymName,
      branchName: member.branchName,
      gymPhone,
      memberName: member.fullName,
      memberPhone: member.phone,
      memberEmail: member.email || undefined,
      planName: contract?.planName || "Membership Fee",
      amount: p.amount,
      paymentMethod: p.paymentMethod,
      paymentStatus: p.paymentStatus,
      paymentDate: p.paymentDate,
      notes: p.notes || undefined,
      outstandingDues: contract?.currentDue ?? undefined,
    };
    setSelectedReceipt(receiptData);
  }

  function handleRenewalSuccess(res: {
    paymentId?: string | null;
    paymentDate: string | null;
    agreedFee: number;
    planName: string;
    amountPaid: number;
    paymentMethod: string;
    startDate: string;
    endDate: string;
  }) {
    router.refresh();
    if (res.paymentId && res.paymentDate) {
      const receiptData: ReceiptData = {
        id: res.paymentId,
        gymName,
        branchName: member.branchName,
        gymPhone,
        memberName: member.fullName,
        memberPhone: member.phone,
        memberEmail: member.email || undefined,
        planName: res.planName,
        amount: res.amountPaid,
        paymentMethod: res.paymentMethod,
        paymentStatus: res.amountPaid >= res.agreedFee ? "paid" : "partial",
        paymentDate: res.paymentDate,
        outstandingDues: Math.max(0, Math.round((res.agreedFee - res.amountPaid) * 100) / 100),
      };
      setSelectedReceipt(receiptData);
    }
  }

  const latestMembership = memberships[0] || null;
  const initials =
    member.fullName
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "M";
  const latestPlanRecord = activeMembership || latestMembership;

  return (
    <div className="space-y-3 md:space-y-4 text-foreground">
      {graceOpen && (
        <GraceOverrideDialog
          member={{ id: member.id, fullName: member.fullName, status: member.status, isExpired: true }}
          isSubmitting={checkInLoading}
          error={actionFeedback?.type === "error" ? actionFeedback.message : null}
          onClose={() => setGraceOpen(false)}
          onConfirm={(reason) => void handleMarkAttendance(true, reason)}
        />
      )}
      <MemberProfileHeroAndTabs
        gymId={gymId}
        member={member}
        initials={initials}
        isMultiBranch={isMultiBranch}
        hasPhone={hasPhone}
        telUrl={telUrl}
        waDirectUrl={waDirectUrl}
        hasActiveOrLatestPlan={Boolean(latestPlanRecord)}
        membershipBadge={badgeInfo}
        permissions={permissions}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        counts={{
          memberships: memberships.length,
          attendance: effectiveAttendance.length,
          payments: payments.length,
        }}
        checkInLoading={checkInLoading}
        actionFeedback={actionFeedback}
        onDismissFeedback={() => setActionFeedback(null)}
        onMarkAttendance={(override) => {
          if (override) {
            setActionFeedback(null);
            setGraceOpen(true);
          } else void handleMarkAttendance();
        }}
        onOpenEdit={() => setIsEditOpen(true)}
        onOpenPayment={openPaymentModal}
        onOpenRenew={handleOpenRenewOrAssign}
        onCopyDetails={copyMemberDetails}
        copiedDetails={copiedDetails}
      />

      {/* TAB: OVERVIEW */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
          {/* Left Column: Membership + Payment Summary */}
          <div className="md:col-span-7 space-y-3 min-w-0">
            <MembershipSummaryCard
              latestPlanRecord={latestPlanRecord}
              activeMembershipDaysLeft={activeMembership?.daysLeft}
              membershipsCount={memberships.length}
              badgeInfo={badgeInfo}
              canManageMembers={permissions.canManageMembers}
              onOpenMembershipHistory={() => setActiveTab("membership")}
              onOpenRenewOrAssign={handleOpenRenewOrAssign}
            />

            {totalPaid === null ? (
              <p role="status">Payment summary unavailable.</p>
            ) : (
              <PaymentSummaryCard
                totalPaid={totalPaid}
                outstandingDues={outstandingDues}
                isBalanceKnown={isBalanceKnown}
                hasUnknownBalanceContract={hasUnknownBalanceContract}
                lastPayment={
                  lastPayment
                    ? {
                        amount: lastPayment.amount,
                        paymentDate: lastPayment.paymentDate,
                      }
                    : null
                }
                canRecordPayments={permissions.canRecordPayments}
                onOpenPaymentsTab={() => setActiveTab("payments")}
                onOpenRecordPayment={openPaymentModal}
              />
            )}
          </div>

          {/* Right Column: Attendance + Additional Information */}
          <div className="md:col-span-5 space-y-3 min-w-0">
            <AttendanceSummaryCard
              currentMonthAttendance={effectiveMonthAttendance}
              lastVisitDate={effectiveAttendance[0]?.checkInDate}
              canRecordAttendance={permissions.canRecordAttendance}
              checkInLoading={checkInLoading}
              onMarkAttendance={() => handleMarkAttendance(false)}
              onOpenAttendanceTab={() => setActiveTab("attendance")}
            />

            <AdditionalInformationCard
              member={member}
              todayStr={todayStr}
              canManageMembers={permissions.canManageMembers}
              onEdit={() => setIsEditOpen(true)}
            />
          </div>
        </div>
      )}

      {/* SUB-VIEW: MEMBERSHIP CONTRACTS */}
      {activeTab === "membership" && (
        <div className="rounded-[var(--radius)] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden text-card-foreground">
          <div className="p-3.5 sm:p-4 border-b border-border flex items-center justify-between gap-2">
            <div className="text-sm font-bold text-foreground">
              Subscription history
            </div>
            {permissions.canManageMembers && (
              <button
                type="button"
                onClick={handleOpenRenewOrAssign}
                className="text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
              >
                + New contract
              </button>
            )}
          </div>
          <div className="md:hidden divide-y divide-divider">
            {memberships.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No membership contracts found.
              </div>
            ) : (
              memberships.map((m) => (
                <div key={m.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground inline-flex items-center gap-1.5 min-w-0">
                      <span className="truncate">{m.planName}</span>
                      {m.isImported && (
                        <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold bg-info-bg text-info-foreground border border-info-border">
                          Imported
                        </span>
                      )}
                    </span>
                    <span className={getStatusBadgeClass(m.status)}>
                      {m.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span>
                      {formatDate(m.startDate)} – {formatDate(m.endDate)}
                    </span>
                    <span className="font-bold text-foreground tabular-nums">
                      {m.isImported && m.agreedFee === null
                        ? "Not recorded"
                        : `₹${m.planPrice.toLocaleString("en-IN")}`}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted text-muted-foreground font-semibold border-b border-border uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-3.5 pl-4">Plan Name</th>
                  <th className="p-3.5">Plan Price</th>
                  <th className="p-3.5">Start Date</th>
                  <th className="p-3.5">End Date</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 pr-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider text-foreground">
                {memberships.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="p-8 text-center text-muted-foreground"
                    >
                      No membership contracts found.
                    </td>
                  </tr>
                ) : (
                  memberships.map((m) => (
                    <tr
                      key={m.id}
                      className="hover:bg-hover transition-colors"
                    >
                      <td className="p-3.5 pl-4 font-semibold text-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <span>{m.planName}</span>
                          {m.isImported && (
                            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold bg-info-bg text-info-foreground border border-info-border">
                              Imported
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="p-3.5 font-semibold tabular-nums">
                        {m.isImported && m.agreedFee === null
                          ? "Not recorded"
                          : `₹${m.planPrice.toLocaleString("en-IN")}`}
                      </td>
                      <td className="p-3.5 text-muted-foreground">
                        {formatDate(m.startDate)}
                      </td>
                      <td className="p-3.5 text-muted-foreground">
                        {formatDate(m.endDate)}
                      </td>
                      <td className="p-3.5">
                        <span className={getStatusBadgeClass(m.status)}>
                          {m.status}
                        </span>
                      </td>
                      <td className="p-3.5 pr-4 text-muted-foreground">
                        {m.notes || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: PAYMENTS */}
      {activeTab === "payments" && totalPaid === null && <p role="status">Payment summary unavailable.</p>}
      {activeTab === "payments" && totalPaid !== null && (
        <div className="space-y-3">
          <KpiGrid columns="2" ariaLabel="Member payment summary">
            <KpiCard
              solid
              density="responsive"
              label="Total recorded payments"
              value={`₹${totalPaid.toLocaleString("en-IN")}`}
              variant="green"
              icon={<Wallet />}
            />
            <KpiCard
              solid
              density="responsive"
              label="Outstanding balance"
              value={
                !isBalanceKnown
                  ? "Not recorded"
                  : `₹${outstandingDues.toLocaleString("en-IN")}`
              }
              subtext={
                hasUnknownBalanceContract && isBalanceKnown && outstandingDues > 0
                  ? "+ unconfirmed balance"
                  : undefined
              }
              variant={
                !isBalanceKnown
                  ? "slate"
                  : outstandingDues > 0
                    ? "amber"
                    : "green"
              }
              icon={<IndianRupee />}
            />
          </KpiGrid>

          <section className="rounded-[var(--radius)] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden text-card-foreground">
            <div className="p-3.5 sm:p-4 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                  Payments & receipts
                </h2>
                <p className="text-xs text-muted-foreground">
                  {payments.length === 1
                    ? "1 recorded payment"
                    : `${payments.length} recorded payments`}
                </p>
              </div>
              {permissions.canRecordPayments && (
                <button
                  type="button"
                  onClick={openPaymentModal}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Wallet className="w-3.5 h-3.5 shrink-0" />
                  <span>Record payment</span>
                </button>
              )}
            </div>

            {(() => {
              const importedWithPaid = memberships.filter(
                (m) => m.isImported && (m.openingPaidAmount ?? 0) > 0
              );
              const showImportedNotice = importedWithPaid.length > 0;
              return (
                <>
                  {showImportedNotice && (
                    <div className="divide-y divide-divider border-b border-divider bg-info-bg/40">
                      {importedWithPaid.map((m) => (
                        <div
                          key={`imported-paid-${m.id}`}
                          className="p-3.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-9 h-9 rounded-lg bg-info-bg text-info-foreground border border-info-border flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-semibold text-foreground truncate">
                                Opening Balance Paid (Imported)
                              </p>
                              <p className="text-xs text-muted-foreground truncate mt-0.5">
                                {m.planName} · Brought over during Quick Migration (not a live cash receipt)
                              </p>
                            </div>
                          </div>
                          <span className="text-sm font-bold text-info-foreground tabular-nums shrink-0">
                            ₹{(m.openingPaidAmount ?? 0).toLocaleString("en-IN")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {payments.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground">
                      {showImportedNotice
                        ? "No live payment receipts recorded since migration."
                        : "No payment records yet."}
                    </div>
                  ) : (
              <div className="divide-y divide-divider">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="p-3.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3 hover:bg-hover transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                        <Receipt className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <strong className="text-sm font-bold text-foreground tabular-nums">
                            ₹
                            {p.amount.toLocaleString("en-IN", {
                              maximumFractionDigits: 2,
                            })}
                          </strong>
                          <span className={getStatusBadgeClass(p.paymentStatus)}>
                            {p.paymentStatus}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {formatDisplayDate(p.paymentDate)} ·{" "}
                          {formatPaymentMethodLabel(p.paymentMethod)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openReceipt(p)}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span>Receipt</span>
                    </button>
                  </div>
                ))}
              </div>
                  )}
                </>
              );
            })()}
          </section>
        </div>
      )}

      {/* TAB: ATTENDANCE */}
      {activeTab === "attendance" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* Left Column: 7-day Strip & Workout Summary */}
          <div className="lg:col-span-5 space-y-3 min-w-0">
            <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                  Attendance overview
                </h2>
                <span className="text-xs text-muted-foreground">
                  {formatDisplayDate(sevenDayStrip[0].dateStr)} –{" "}
                  {formatDisplayDate(todayStr)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[11px] text-muted-foreground">
                    Visits this month
                  </p>
                  <p className="text-sm font-semibold text-foreground tabular-nums">
                    {effectiveMonthAttendance}
                  </p>
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[11px] text-muted-foreground">Last visit</p>
                  <p className="text-sm font-semibold text-foreground truncate">
                    {lastVisitLabel}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {sevenDayStrip.map((day) => (
                  <div
                    key={day.dateStr}
                    className="flex flex-col items-center gap-1 text-[10px] text-muted-foreground min-w-0"
                  >
                    <span className="font-semibold tabular-nums">
                      {day.dayNum}
                    </span>
                    <span
                      aria-label={`${formatDisplayDate(day.dateStr)}: ${
                        day.visited ? "visited" : "no visit"
                      }`}
                      className={`w-full max-w-[36px] aspect-square rounded-[6px] border flex items-center justify-center ${
                        day.visited
                          ? "bg-success-bg text-success-foreground border-success-border"
                          : "bg-muted text-muted-foreground border-border"
                      }`}
                    >
                      {day.visited ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <span aria-hidden="true">–</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>

              <p className="text-[11px] text-muted-foreground">
                Highlighted days indicate recorded visits in the last 7 days.
              </p>

              {permissions.canRecordAttendance && (
                <button
                  type="button"
                  disabled={checkInLoading || isCheckedInToday}
                  onClick={() => {
                    if (!isCheckedInToday) handleMarkAttendance(false);
                  }}
                  className={
                    isCheckedInToday
                      ? "w-full min-h-[40px] px-3 py-2 rounded-lg border border-success-border bg-success-bg text-success-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-default disabled:opacity-100"
                      : "w-full min-h-[40px] px-3 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  }
                >
                  {checkInLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                      <span>Checking in...</span>
                    </>
                  ) : isCheckedInToday ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Checked in today</span>
                    </>
                  ) : (
                    <span>Mark check-in today</span>
                  )}
                </button>
              )}
            </section>

            <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
                  <Dumbbell className="w-4 h-4 text-muted-foreground" />
                  <span>Recent workouts</span>
                </span>
                {usualVisitSummary.status === "dominant" &&
                  usualVisitSummary.period && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-foreground">
                      <BarChart3 className="w-3.5 h-3.5" />
                      Usual: {usualVisitSummary.period}
                    </span>
                  )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">This week</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {recentWorkoutCounts.thisWeek}{" "}
                    {recentWorkoutCounts.thisWeek === 1 ? "visit" : "visits"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Last 7 days</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {recentWorkoutCounts.last7Days}{" "}
                    {recentWorkoutCounts.last7Days === 1 ? "visit" : "visits"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Last 30 days</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {recentWorkoutCounts.last30Days}{" "}
                    {recentWorkoutCounts.last30Days === 1 ? "visit" : "visits"}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-divider">
                  <span className="text-muted-foreground">Total recorded</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {effectiveTotalWorkouts}{" "}
                    {effectiveTotalWorkouts === 1 ? "visit" : "visits"}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Attendance History */}
          <section className="lg:col-span-7 rounded-[var(--radius)] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden text-card-foreground min-w-0">
            <div className="p-3.5 sm:p-4 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                  Attendance history
                </h2>
                <p className="text-xs text-muted-foreground">
                  {filteredAttendance.length} of {effectiveAttendance.length}
                  {effectiveAttendance.length >= 50 ? " recent" : ""} visits
                </p>
              </div>

              <div className="w-[140px] shrink-0">
                <select
                  value={attendancePeriodFilter}
                  onChange={(e) =>
                    setAttendancePeriodFilter(e.target.value as "all" | VisitPeriod)
                  }
                  aria-label="Filter visits by time of day"
                  className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                >
                  <option value="all" className="bg-popover text-popover-foreground">All Time</option>
                  <option value="Morning" className="bg-popover text-popover-foreground">Morning</option>
                  <option value="Afternoon" className="bg-popover text-popover-foreground">Afternoon</option>
                  <option value="Evening" className="bg-popover text-popover-foreground">Evening</option>
                </select>
              </div>
            </div>

            {filteredAttendance.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                {effectiveAttendance.length === 0
                  ? "No attendance records yet."
                  : "No visits match the selected time-of-day filter."}
              </div>
            ) : (
              <div className="divide-y divide-divider">
                {filteredAttendance.map((att) => {
                  const period = getVisitPeriodIST(att.checkInTime);
                  const methodLabel = formatCheckInMethod(att.checkInMethod);

                  return (
                    <div
                      key={att.id}
                      className="p-3.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3 hover:bg-hover transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                          {period === "Morning" ? (
                            <Sunrise className="w-4 h-4" />
                          ) : period === "Afternoon" ? (
                            <Sun className="w-4 h-4" />
                          ) : period === "Evening" ? (
                            <Moon className="w-4 h-4" />
                          ) : (
                            <Clock className="w-4 h-4" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <strong className="text-[13px] sm:text-sm font-bold text-foreground block truncate">
                            {formatRelativeVisitDateIST(
                              att.checkInDate,
                              todayStr
                            )}
                          </strong>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {methodLabel}
                            {isMultiBranch && (att.branchName || member.branchName) && (
                              <>
                                {" · "}
                                <span className="inline-flex items-center gap-0.5">
                                  <MapPin className="w-3 h-3 inline shrink-0" />
                                  {att.branchName || member.branchName}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <span className="text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {formatAttendanceTimeIST(att.checkInTime)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Quick Record Payment Modal (ResponsiveMemberDialog) */}
      <ResponsiveMemberDialog
        isOpen={isPaymentModalOpen}
        onRequestClose={() => {
          if (!payLoading) setIsPaymentModalOpen(false);
        }}
        preventClose={payLoading}
        title={isMembershipSettled ? "Already paid" : "Record payment"}
        subtitle={member.fullName}
        icon={
          isMembershipSettled ? (
            <Check className="w-4 h-4 text-success-foreground" />
          ) : (
            <Wallet className="w-4 h-4" />
          )
        }
        maxWidthClass="md:max-w-[460px]"
        footer={
          isMembershipSettled ? (
            <div className="flex flex-wrap items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              {permissions.canManageMembers && (
                <button
                  type="button"
                  onClick={() => {
                    setIsPaymentModalOpen(false);
                    setIsRenewOpen(true);
                  }}
                  className="min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  <span>Renew / Assign Membership</span>
                </button>
              )}
            </div>
          ) : isPaymentBlocked ? (
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              {financialReadError && (
                <button
                  type="button"
                  onClick={() => startTransition(() => router.refresh())}
                  className="min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                disabled={payLoading}
                onClick={() => setIsPaymentModalOpen(false)}
                className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="member-profile-payment-form"
                disabled={payLoading}
                className="min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {payLoading && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                )}
                <span>Save payment</span>
              </button>
            </div>
          )
        }
      >
        {isMembershipSettled ? (
          <div className="rounded-xl border border-success-border bg-success-bg/70 p-4 text-center space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-success-bg border border-success-border text-success-foreground flex items-center justify-center mx-auto">
              <Check className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-bold text-foreground">
              Membership already paid in full
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              This member has <strong className="text-foreground">₹0</strong>{" "}
              outstanding balance on their current membership. To collect a new
              fee, renew or assign a new membership.
            </p>
          </div>
        ) : financialReadError ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive-border bg-destructive-bg p-4 text-xs font-medium text-destructive-foreground"
          >
            Financial records could not be verified. Retry before recording a payment.
          </div>
        ) : isPaymentBlocked ? (
          <div
            role="status"
            className="rounded-xl border border-warning-border bg-warning-bg p-4 text-xs font-medium text-warning-foreground"
          >
            This contract has an unconfirmed opening balance and cannot accept direct payments until it is confirmed.
          </div>
        ) : (
        <form
          id="member-profile-payment-form"
          onSubmit={handleQuickPaymentSubmit}
          className="space-y-3.5"
        >
          {outstandingDues > 0 && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-warning-bg border border-warning-border text-xs text-warning-foreground font-semibold">
              <span>Current balance due</span>
              <span className="tabular-nums">
                ₹{outstandingDues.toLocaleString("en-IN")}
              </span>
            </div>
          )}

          {payError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-destructive-bg border border-destructive-border text-xs font-medium text-destructive-foreground"
            >
              {payError}
            </div>
          )}

          <FormField label="Amount (₹)" htmlFor="mp-pay-amount" required>
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3 text-sm font-medium text-muted-foreground">₹</span>
              <input
                id="mp-pay-amount"
                type="number"
                step="any"
                inputMode="decimal"
                min={0}
                max={paymentTargetDue !== null && paymentTargetDue > 0 ? paymentTargetDue : undefined}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="0"
                className="w-full h-11 md:h-10 pl-7 pr-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
              />
            </div>
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Method" htmlFor="mp-pay-method" required>
              <select
                id="mp-pay-method"
                value={payMethod}
                onChange={(e) =>
                  setPayMethod(
                    e.target.value as
                      | "cash"
                      | "upi"
                      | "card"
                      | "bank_transfer"
                      | "cheque"
                      | "other"
                  )
                }
                aria-label="Payment method"
                className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
              >
                <option value="upi" className="bg-popover text-popover-foreground">UPI</option>
                <option value="cash" className="bg-popover text-popover-foreground">Cash</option>
                <option value="card" className="bg-popover text-popover-foreground">Card</option>
                <option value="bank_transfer" className="bg-popover text-popover-foreground">Bank Transfer</option>
                <option value="cheque" className="bg-popover text-popover-foreground">Cheque</option>
                <option value="other" className="bg-popover text-popover-foreground">Other</option>
              </select>
            </FormField>
            <FormField label="Payment date" htmlFor="mp-pay-date" required>
              <input
                id="mp-pay-date"
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                aria-label="Payment date"
                className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
              />
            </FormField>
          </div>

          <div>
            <label
              htmlFor="mp-pay-notes"
              className="block text-sm font-medium text-foreground mb-1.5"
            >
              Notes{" "}
              <span className="text-xs font-normal text-muted-foreground">(optional)</span>
            </label>
            <input
              id="mp-pay-notes"
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Payment reference or note"
              className="w-full min-h-[42px] px-3 rounded-lg bg-input-bg border border-input text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </form>
        )}
      </ResponsiveMemberDialog>

      {/* Reused Edit, Renew, Receipt Modals */}
      <EditMemberModal
        gymId={gymId}
        member={{
          id: member.id,
          fullName: member.fullName,
          phone: member.phone,
          email: member.email,
          avatarUrl: member.avatarUrl ?? null,
          branchId: member.branchId,
          status: member.status,
          notes: member.notes,
          createdAt: member.createdAt,
          joiningDate: member.joiningDate ?? null,
          importedAt: member.importedAt ?? null,
          gender: member.gender ?? null,
          dateOfBirth: member.dateOfBirth ?? null,
          address: member.address ?? null,
          emergencyContactName: member.emergencyContactName ?? null,
          emergencyContactPhone: member.emergencyContactPhone ?? null,
          extendedProfileSupported: member.extendedProfileSupported,
        }}
        branches={branches}
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        onSuccess={() => router.refresh()}
      />

      <AssignMembershipModal
        gymId={gymId}
        members={[
          {
            id: member.id,
            fullName: member.fullName,
            phone: member.phone,
            branchId: member.branchId,
            branchName: member.branchName,
          },
        ]}
        plans={plans.map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          durationDays: p.durationDays,
          branchId: member.branchId,
          isActive: true,
        }))}
        initialMemberId={member.id}
        eligibilityByMemberId={assignmentEligibilityByMemberId}
        isOpen={isAssignOpen}
        onClose={() => setIsAssignOpen(false)}
        onSuccess={(result) => {
          setIsAssignOpen(false);
          setActionFeedback({
            type: "success",
            message: `Assigned "${result.planName}" to ${result.memberName}.`,
          });
          startTransition(() => router.refresh());
        }}
      />

      <RenewMembershipModal
        gymId={gymId}
        branchId={member.branchId}
        memberId={member.id}
        memberName={member.fullName}
        currentPlanId={activeMembership?.planId}
        currentMembership={memberships.find((m) => m.status === "active" && m.endDate >= todayStr)}
        plans={plans}
        isOpen={isRenewOpen}
        onClose={() => setIsRenewOpen(false)}
        onSuccess={handleRenewalSuccess}
      />

      {selectedReceipt && (
        <ReceiptModal
          receipt={selectedReceipt}
          isOpen={true}
          onClose={() => setSelectedReceipt(null)}
          showBranch={isMultiBranch}
        />
      )}
    </div>
  );
}
