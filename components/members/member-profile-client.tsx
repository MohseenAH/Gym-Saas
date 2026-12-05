"use client";

import { useState, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Calendar,
  Dumbbell,
  FileText,
  IndianRupee,
  Clock,
  MapPin,
  Moon,
  Sun,
  Sunrise,
  X,
  Loader2,
} from "lucide-react";
import {
  computeRecentWorkoutCounts,
  computeUsualVisitPeriod,
  formatAttendanceTimeIST,
  formatCheckInMethod,
  formatRelativeVisitDateIST,
  getVisitPeriodIST,
  type VisitPeriod,
} from "@/lib/attendance-utils";
import { EditMemberModal } from "@/components/members/edit-member-modal";
import {
  RenewMembershipModal,
  MembershipPlanOption,
} from "@/components/members/renew-membership-modal";
import { ReceiptModal, ReceiptData } from "@/components/payments/receipt-modal";
import { staffCheckInAction } from "@/lib/actions/attendance";
import { recordPaymentAction } from "@/lib/actions/payments";
import { getStatusBadgeClass, formatDate } from "@/lib/utils";
import { MemberProfileHeroAndTabs } from "@/components/members/member-profile-sections";
import {
  AdditionalInformationCard,
  AttendanceSummaryCard,
  MemberAccountCard,
  MemberDetailsCard,
  MemberQuickActionsCard,
  MembershipSummaryCard,
  PaymentSummaryCard,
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
  };
  member: {
    id: string;
    fullName: string;
    phone: string;
    email?: string | null;
    branchId: string;
    branchName: string;
    status: "active" | "inactive" | "suspended";
    notes?: string | null;
    createdAt: string;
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
  } | null;
  memberships: {
    id: string;
    planId?: string;
    planName: string;
    planPrice: number;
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
  totalPaid: number;
  outstandingDues: number;
  totalWorkouts: number;
  currentMonthAttendance: number;
}

type ProfileTab = "overview" | "membership" | "attendance" | "payments" | "activity";

interface ActivityEvent {
  id: string;
  type: "attendance" | "payment" | "membership";
  title: string;
  subtitle: string;
  dateStr: string;
  sortKey: string;
}

function getMembershipBadgeInfo(
  memberStatus: string,
  activeMembership: MemberProfileClientProps["activeMembership"],
  memberships: MemberProfileClientProps["memberships"]
): { label: string; className: string; isTrial: boolean; isExpired: boolean; isUnassigned: boolean } {
  if (memberStatus === "suspended") {
    return {
      label: "Suspended",
      className: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
      isTrial: false,
      isExpired: false,
      isUnassigned: false,
    };
  }
  if (memberStatus === "inactive") {
    return {
      label: "Inactive",
      className: "bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/25",
      isTrial: false,
      isExpired: false,
      isUnassigned: false,
    };
  }
  if (activeMembership) {
    const isTrial = activeMembership.planName.toLowerCase().includes("trial");
    if (activeMembership.daysLeft < 0) {
      return {
        label: "Expired",
        className: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
        isTrial,
        isExpired: true,
        isUnassigned: false,
      };
    }
    if (isTrial) {
      return {
        label: "Trial",
        className: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/25",
        isTrial: true,
        isExpired: false,
        isUnassigned: false,
      };
    }
    if (activeMembership.daysLeft <= 7) {
      return {
        label: "Expiring Soon",
        className: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
        isTrial: false,
        isExpired: false,
        isUnassigned: false,
      };
    }
    return {
      label: "Active",
      className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
      isTrial: false,
      isExpired: false,
      isUnassigned: false,
    };
  }
  if (memberships.length > 0) {
    return {
      label: "Expired",
      className: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
      isTrial: false,
      isExpired: true,
      isUnassigned: false,
    };
  }
  return {
    label: "Unassigned",
    className: "bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/25",
    isTrial: false,
    isExpired: false,
    isUnassigned: true,
  };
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
  totalWorkouts,
  currentMonthAttendance,
}: MemberProfileClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<ProfileTab>("overview");
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isRenewOpen, setIsRenewOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<ReceiptData | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedDetails, setCopiedDetails] = useState(false);
  const [attendancePeriodFilter, setAttendancePeriodFilter] = useState<"all" | VisitPeriod>("all");

  // Check-in quick action state
  const [checkInLoading, setCheckInLoading] = useState(false);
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

  const cleanPhone = (member.phone || "").replace(/\D/g, "");
  const hasPhone = cleanPhone.length >= 7;
  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const waDirectUrl = hasPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(
        `Hello ${member.fullName}! This is ${gymName}.`
      )}`
    : "#";
  const telUrl = hasPhone ? `tel:${cleanPhone}` : "#";
  const shortMemberId = `#${member.id.slice(0, 8).toUpperCase()}`;

  const badgeInfo = getMembershipBadgeInfo(member.status, activeMembership, memberships);

  // Confirmed payments only
  const confirmedPayments = payments.filter(
    (p) => p.paymentStatus === "paid" || p.paymentStatus === "partial"
  );

  // Attendance insights derived strictly from loaded recent visits (max 50 rows)
  const usualVisitSummary = computeUsualVisitPeriod(
    attendance.map((att) => att.checkInTime)
  );
  const recentWorkoutCounts = computeRecentWorkoutCounts(
    attendance.map((att) => att.checkInDate),
    todayStr
  );
  const lastVisitLabel = attendance[0]?.checkInDate
    ? formatRelativeVisitDateIST(attendance[0].checkInDate, todayStr)
    : "No visits yet";
  const filteredAttendance =
    attendancePeriodFilter === "all"
      ? attendance
      : attendance.filter(
          (att) => getVisitPeriodIST(att.checkInTime) === attendancePeriodFilter
        );

  // Real chronological activity events
  const activityEvents: ActivityEvent[] = [
    ...attendance.map((att) => ({
      id: `att-${att.id}`,
      type: "attendance" as const,
      title: `Checked in (${att.checkInMethod.replace("_", " ").toUpperCase()})`,
      subtitle: att.branchName || member.branchName,
      dateStr: att.checkInDate,
      sortKey: att.checkInTime || `${att.checkInDate}T00:00:00`,
    })),
    ...confirmedPayments.map((p) => ({
      id: `pay-${p.id}`,
      type: "payment" as const,
      title: `Payment of ₹${p.amount.toLocaleString("en-IN")} received`,
      subtitle: `${p.paymentMethod.toUpperCase()} • ${p.paymentStatus}`,
      dateStr: p.paymentDate,
      sortKey: p.createdAt || `${p.paymentDate}T00:00:00`,
    })),
    ...memberships.map((m) => ({
      id: `mem-${m.id}`,
      type: "membership" as const,
      title: `${m.planName} (${m.status})`,
      subtitle: `${formatDate(m.startDate)} – ${formatDate(m.endDate)}`,
      dateStr: m.startDate,
      sortKey: m.createdAt || `${m.startDate}T00:00:00`,
    })),
  ].sort((a, b) => b.sortKey.localeCompare(a.sortKey));

  function copyMemberId() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(shortMemberId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    }
  }

  function copyMemberDetails() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      const summaryLines = [
        `Name: ${member.fullName}`,
        `Member ID: ${shortMemberId}`,
        `Phone: ${member.phone}`,
        `Email: ${member.email || "Not provided"}`,
        `Branch: ${member.branchName}`,
        `Account Status: ${member.status}`,
        `Active Plan: ${activeMembership ? activeMembership.planName : "None"}`,
        `Balance Due: ₹${outstandingDues.toLocaleString("en-IN")}`,
      ].join("\n");
      navigator.clipboard.writeText(summaryLines);
      setCopiedDetails(true);
      setTimeout(() => setCopiedDetails(false), 1800);
    }
  }

  async function handleMarkAttendance(isOverride = false) {
    setCheckInLoading(true);
    setActionFeedback(null);
    try {
      const res = await staffCheckInAction({
        gymId,
        branchId: member.branchId,
        memberId: member.id,
        isOverride,
        overrideReason: isOverride ? "Staff profile quick check-in override" : undefined,
      });
      if (res.success) {
        setActionFeedback({
          type: "success",
          message: "Attendance marked successfully for today.",
        });
        startTransition(() => router.refresh());
      } else {
        setActionFeedback({
          type: "error",
          message: res.error || "Could not mark attendance.",
          canOverride: Boolean(res.isExpired && !isOverride && permissions.canManageMembers),
        });
      }
    } catch (err) {
      setActionFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to mark attendance.",
      });
    } finally {
      setCheckInLoading(false);
    }
  }

  async function handleQuickPaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPayError(null);
    const numAmount = parseFloat(payAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setPayError("Please enter a valid positive amount.");
      return;
    }

    setPayLoading(true);
    try {
      const res = await recordPaymentAction({
        gymId,
        branchId: member.branchId,
        memberId: member.id,
        membershipId: activeMembership?.id || null,
        amount: numAmount,
        paymentMethod: payMethod,
        paymentDate: payDate,
        paymentStatus: "paid",
        notes: payNotes.trim() || null,
      });

      if (!res || !res.success) {
        setPayError(res?.error || "Failed to record payment.");
        setPayLoading(false);
        return;
      }

      setPayLoading(false);
      setIsPaymentModalOpen(false);
      setPayNotes("");
      setActionFeedback({
        type: "success",
        message: `Payment of ₹${numAmount.toLocaleString("en-IN")} recorded.`,
      });
      startTransition(() => router.refresh());
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Failed to record payment.");
      setPayLoading(false);
    }
  }

  function openReceipt(p: (typeof payments)[0]) {
    const receiptData: ReceiptData = {
      id: p.id,
      gymName,
      branchName: member.branchName,
      gymPhone,
      memberName: member.fullName,
      memberPhone: member.phone,
      memberEmail: member.email || undefined,
      planName: activeMembership?.planName || "Membership Fee",
      amount: p.amount,
      paymentMethod: p.paymentMethod,
      paymentStatus: p.paymentStatus,
      paymentDate: p.paymentDate,
      notes: p.notes || undefined,
      outstandingDues: outstandingDues > 0 ? outstandingDues : 0,
    };
    setSelectedReceipt(receiptData);
  }

  function handleRenewalSuccess(res: {
    paymentId?: string | null;
    planName: string;
    amountPaid: number;
    paymentMethod: string;
    startDate: string;
    endDate: string;
  }) {
    router.refresh();
    if (res.paymentId) {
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
        paymentStatus: "paid",
        paymentDate: res.startDate,
        outstandingDues: 0,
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
  const totalBilled = totalPaid + outstandingDues;

  return (
    <div className="space-y-3 md:space-y-5 text-foreground">
      <MemberProfileHeroAndTabs
        gymId={gymId}
        member={member}
        initials={initials}
        shortMemberId={shortMemberId}
        hasPhone={hasPhone}
        telUrl={telUrl}
        waDirectUrl={waDirectUrl}
        outstandingDues={outstandingDues}
        hasActiveOrLatestPlan={Boolean(latestPlanRecord)}
        membershipBadge={badgeInfo}
        permissions={permissions}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        counts={{
          memberships: memberships.length,
          attendance: attendance.length,
          payments: payments.length,
          activity: activityEvents.length,
        }}
        checkInLoading={checkInLoading}
        actionFeedback={actionFeedback}
        onDismissFeedback={() => setActionFeedback(null)}
        onMarkAttendance={handleMarkAttendance}
        onOpenEdit={() => setIsEditOpen(true)}
        onOpenPayment={() => {
          setPayAmount(outstandingDues > 0 ? String(outstandingDues) : "");
          setIsPaymentModalOpen(true);
        }}
        onOpenRenew={() => setIsRenewOpen(true)}
        onCopyMemberId={copyMemberId}
        copiedId={copiedId}
        onCopyDetails={copyMemberDetails}
        copiedDetails={copiedDetails}
      />

      {/* TAB: OVERVIEW */}
      {activeTab === "overview" && (
        <div>
          {/* Mobile Vertical Stack (Exact 10-Step Priority Order: Items 4–10 after 1-3 Hero/Comms/Tabs) */}
          <div className="md:hidden space-y-3">
            {/* 4. Membership Summary */}
            <MembershipSummaryCard
              latestPlanRecord={latestPlanRecord}
              activeMembershipDaysLeft={activeMembership?.daysLeft}
              badgeInfo={badgeInfo}
              canManageMembers={permissions.canManageMembers}
              onOpenMembershipHistory={() => setActiveTab("membership")}
              onOpenRenewOrAssign={() => setIsRenewOpen(true)}
            />

            {/* 5. Payment Summary */}
            <PaymentSummaryCard
              totalBilled={totalBilled}
              totalPaid={totalPaid}
              outstandingDues={outstandingDues}
              canRecordPayments={permissions.canRecordPayments}
              onOpenPaymentsTab={() => setActiveTab("payments")}
              onOpenRecordPayment={() => {
                setPayAmount(outstandingDues > 0 ? String(outstandingDues) : "");
                setIsPaymentModalOpen(true);
              }}
            />

            {/* 6. Attendance Summary */}
            <AttendanceSummaryCard
              currentMonthAttendance={currentMonthAttendance}
              totalWorkouts={totalWorkouts}
              lastVisitDate={attendance[0]?.checkInDate}
              onOpenAttendanceTab={() => setActiveTab("attendance")}
            />

            {/* 7. Quick Actions */}
            <MemberQuickActionsCard
              permissions={permissions}
              hasLatestPlan={Boolean(latestPlanRecord)}
              hasPhone={hasPhone}
              waDirectUrl={waDirectUrl}
              checkInLoading={checkInLoading}
              onMarkAttendance={() => handleMarkAttendance(false)}
              onOpenRenewOrAssign={() => setIsRenewOpen(true)}
              onOpenRecordPayment={() => {
                setPayAmount(outstandingDues > 0 ? String(outstandingDues) : "");
                setIsPaymentModalOpen(true);
              }}
              onViewMembership={() => setActiveTab("membership")}
            />

            {/* 8. Expandable Member Details (2-col compact field layout, full-width email) */}
            <MemberDetailsCard
              member={member}
              canManageMembers={permissions.canManageMembers}
              collapsible={true}
              defaultExpanded={false}
              onEdit={() => setIsEditOpen(true)}
            />

            {/* 9. Expandable Additional Information (collapsed by default) */}
            <AdditionalInformationCard
              notes={member.notes}
              canManageMembers={permissions.canManageMembers}
              onEdit={() => setIsEditOpen(true)}
            />

            {/* 10. Member Account */}
            <MemberAccountCard
              status={member.status}
              hasPortalUser={Boolean(member.userId)}
              onCopyInviteUrl={() => {}}
              copiedInvite={false}
            />
          </div>

          {/* Desktop 2-Column Workspace Layout (~55% Left / ~45% Right) */}
          <div className="hidden md:grid md:grid-cols-12 gap-4 items-start">
            {/* Left Column (~55% -> 7/12): Membership, Payment, Attendance, Quick Actions */}
            <div className="md:col-span-7 space-y-4">
              <MembershipSummaryCard
                latestPlanRecord={latestPlanRecord}
                activeMembershipDaysLeft={activeMembership?.daysLeft}
                badgeInfo={badgeInfo}
                canManageMembers={permissions.canManageMembers}
                onOpenMembershipHistory={() => setActiveTab("membership")}
                onOpenRenewOrAssign={() => setIsRenewOpen(true)}
              />

              <PaymentSummaryCard
                totalBilled={totalBilled}
                totalPaid={totalPaid}
                outstandingDues={outstandingDues}
                canRecordPayments={permissions.canRecordPayments}
                onOpenPaymentsTab={() => setActiveTab("payments")}
                onOpenRecordPayment={() => {
                  setPayAmount(outstandingDues > 0 ? String(outstandingDues) : "");
                  setIsPaymentModalOpen(true);
                }}
              />

              <AttendanceSummaryCard
                currentMonthAttendance={currentMonthAttendance}
                totalWorkouts={totalWorkouts}
                lastVisitDate={attendance[0]?.checkInDate}
                onOpenAttendanceTab={() => setActiveTab("attendance")}
              />

              <MemberQuickActionsCard
                permissions={permissions}
                hasLatestPlan={Boolean(latestPlanRecord)}
                hasPhone={hasPhone}
                waDirectUrl={waDirectUrl}
                checkInLoading={checkInLoading}
                onMarkAttendance={() => handleMarkAttendance(false)}
                onOpenRenewOrAssign={() => setIsRenewOpen(true)}
                onOpenRecordPayment={() => {
                  setPayAmount(outstandingDues > 0 ? String(outstandingDues) : "");
                  setIsPaymentModalOpen(true);
                }}
                onViewMembership={() => setActiveTab("membership")}
              />
            </div>

            {/* Right Column (~45% -> 5/12): Categorized Member Details, Additional Info (collapsed), Account Status */}
            <div className="md:col-span-5 space-y-4">
              <MemberDetailsCard
                member={member}
                canManageMembers={permissions.canManageMembers}
                collapsible={false}
                defaultExpanded={true}
                onEdit={() => setIsEditOpen(true)}
              />

              <AdditionalInformationCard
                notes={member.notes}
                canManageMembers={permissions.canManageMembers}
                onEdit={() => setIsEditOpen(true)}
              />

              <MemberAccountCard
                status={member.status}
                hasPortalUser={Boolean(member.userId)}
                onCopyInviteUrl={() => {}}
                copiedInvite={false}
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB: MEMBERSHIP */}
      {activeTab === "membership" && (
        <div className="bg-card rounded-3xl border border-border shadow-xs overflow-hidden text-card-foreground">
          <div className="p-4 sm:p-5 border-b border-border flex items-center justify-between">
            <div className="text-sm font-bold text-foreground">
              Subscription History
            </div>
            {permissions.canManageMembers && (
              <button
                type="button"
                onClick={() => setIsRenewOpen(true)}
                className="text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                + New Contract
              </button>
            )}
          </div>
          <div className="md:hidden divide-y divide-border">
            {memberships.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No membership contracts found.
              </div>
            ) : (
              memberships.map((m) => (
                <div key={m.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground truncate">
                      {m.planName}
                    </span>
                    <span className={getStatusBadgeClass(m.status)}>
                      {m.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span>
                      {formatDate(m.startDate)} – {formatDate(m.endDate)}
                    </span>
                    <span className="font-bold text-foreground">
                      ₹{m.planPrice.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-4 pl-5">Plan Name</th>
                  <th className="p-4">Plan Price</th>
                  <th className="p-4">Start Date</th>
                  <th className="p-4">End Date</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 pr-5">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-foreground">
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
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="p-4 pl-5 font-bold text-foreground">
                        {m.planName}
                      </td>
                      <td className="p-4 font-semibold">
                        ₹{m.planPrice.toLocaleString("en-IN")}
                      </td>
                      <td className="p-4 font-medium text-muted-foreground">
                        {formatDate(m.startDate)}
                      </td>
                      <td className="p-4 font-medium text-muted-foreground">
                        {formatDate(m.endDate)}
                      </td>
                      <td className="p-4">
                        <span className={getStatusBadgeClass(m.status)}>
                          {m.status}
                        </span>
                      </td>
                      <td className="p-4 pr-5 text-muted-foreground italic">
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
      {activeTab === "payments" && (
        <div className="bg-card rounded-3xl border border-border shadow-xs overflow-hidden text-card-foreground">
          <div className="p-4 sm:p-5 border-b border-border flex items-center justify-between">
            <div className="text-sm font-bold text-foreground">
              Payment Ledger & Receipts
            </div>
            <div className="text-xs text-muted-foreground font-medium">
              {payments.length} entries
            </div>
          </div>
          <div className="md:hidden divide-y divide-border">
            {payments.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No payments recorded yet for this member.
              </div>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-black text-foreground">
                      ₹
                      {p.amount.toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                    <span className={getStatusBadgeClass(p.paymentStatus)}>
                      {p.paymentStatus}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span>
                      {formatDate(p.paymentDate)} •{" "}
                      <span className="uppercase font-semibold">
                        {p.paymentMethod}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => openReceipt(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground rounded-lg font-bold text-[11px] transition-colors cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      Receipt
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-4 pl-5">Receipt Ref</th>
                  <th className="p-4">Payment Date</th>
                  <th className="p-4">Amount</th>
                  <th className="p-4">Method</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 pr-5 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-foreground">
                {payments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="p-8 text-center text-muted-foreground"
                    >
                      No payments recorded yet for this member.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr
                      key={p.id}
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="p-4 pl-5 font-mono font-bold text-foreground">
                        #{p.id.slice(0, 8).toUpperCase()}
                      </td>
                      <td className="p-4 font-medium text-muted-foreground">
                        {formatDate(p.paymentDate)}
                      </td>
                      <td className="p-4 font-black text-foreground">
                        ₹
                        {p.amount.toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td className="p-4 uppercase font-bold text-muted-foreground text-[11px]">
                        {p.paymentMethod}
                      </td>
                      <td className="p-4">
                        <span className={getStatusBadgeClass(p.paymentStatus)}>
                          {p.paymentStatus}
                        </span>
                      </td>
                      <td className="p-4 pr-5 text-right">
                        <button
                          type="button"
                          onClick={() => openReceipt(p)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground rounded-xl font-bold text-xs transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          View Receipt
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: ATTENDANCE (04-E) */}
      {activeTab === "attendance" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Insights Column */}
          <div className="lg:col-span-4 space-y-4">
            {/* Usual Visit Period */}
            <section className="bg-card rounded-2xl border border-border shadow-xs p-4 sm:p-5 text-card-foreground space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-wider">
                <BarChart3 className="w-4 h-4 text-primary" />
                <span>Usual visit period</span>
              </div>

              {usualVisitSummary.status === "dominant" && usualVisitSummary.period ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xl font-extrabold text-primary">
                      {usualVisitSummary.period}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {usualVisitSummary.timeWindow}
                    </p>
                    <p className="text-[11px] text-muted-foreground/85">
                      Based on {usualVisitSummary.dominantCount} of{" "}
                      {usualVisitSummary.totalCount} recent visits
                    </p>
                  </div>
                  <div className="w-12 h-12 rounded-2xl bg-primary/12 border border-primary/25 text-primary flex items-center justify-center shrink-0">
                    {usualVisitSummary.period === "Morning" ? (
                      <Sunrise className="w-6 h-6" />
                    ) : usualVisitSummary.period === "Afternoon" ? (
                      <Sun className="w-6 h-6" />
                    ) : (
                      <Moon className="w-6 h-6" />
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-base font-bold text-foreground">
                    {usualVisitSummary.status === "tied"
                      ? "Varied Schedule"
                      : usualVisitSummary.status === "insufficient"
                      ? "Collecting Pattern"
                      : "No Visits Yet"}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {usualVisitSummary.status === "tied"
                      ? `Equal visits across multiple periods (based on ${usualVisitSummary.totalCount} recent visits).`
                      : usualVisitSummary.status === "insufficient"
                      ? "Based on 1 recent visit — pattern appears after 2+ visits."
                      : "Usual visit period will appear once workouts are recorded."}
                  </p>
                </div>
              )}
            </section>

            {/* Recent Workouts & Attendance Summary */}
            <section className="bg-card rounded-2xl border border-border shadow-xs p-4 sm:p-5 text-card-foreground space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                <Dumbbell className="w-4 h-4 text-primary" />
                <span>Recent workouts</span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 pb-3 border-b border-border/80">
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">This Month</p>
                  <p className="text-sm font-extrabold text-foreground mt-0.5 tabular-nums">
                    {currentMonthAttendance}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">Total Recorded</p>
                  <p className="text-sm font-extrabold text-foreground mt-0.5 tabular-nums">
                    {totalWorkouts}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">Last Visit</p>
                  <p className="text-xs sm:text-sm font-bold text-foreground mt-0.5 truncate">
                    {lastVisitLabel}
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Calendar className="w-3.5 h-3.5" />
                    This week
                  </span>
                  <span className="font-bold text-primary tabular-nums">
                    {recentWorkoutCounts.thisWeek}{" "}
                    {recentWorkoutCounts.thisWeek === 1 ? "visit" : "visits"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Calendar className="w-3.5 h-3.5" />
                    Last 7 days
                  </span>
                  <span className="font-bold text-primary tabular-nums">
                    {recentWorkoutCounts.last7Days}{" "}
                    {recentWorkoutCounts.last7Days === 1 ? "visit" : "visits"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Calendar className="w-3.5 h-3.5" />
                    Last 30 days
                  </span>
                  <span className="font-bold text-primary tabular-nums">
                    {recentWorkoutCounts.last30Days}{" "}
                    {recentWorkoutCounts.last30Days === 1 ? "visit" : "visits"}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Right History Column */}
          <section className="lg:col-span-8 bg-card rounded-2xl border border-border shadow-xs overflow-hidden text-card-foreground">
            <div className="p-4 sm:p-5 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Calendar className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Attendance History
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    {filteredAttendance.length} of {attendance.length}
                    {attendance.length >= 50 ? " recent" : ""} recorded visits
                  </p>
                </div>
              </div>

              <select
                value={attendancePeriodFilter}
                onChange={(e) =>
                  setAttendancePeriodFilter(e.target.value as "all" | VisitPeriod)
                }
                aria-label="Filter visits by time of day"
                className="h-9 px-3 rounded-xl border border-border bg-muted/40 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="all">All Time</option>
                <option value="Morning">Morning</option>
                <option value="Afternoon">Afternoon</option>
                <option value="Evening">Evening</option>
              </select>
            </div>

            {filteredAttendance.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                {attendance.length === 0
                  ? "No check-ins recorded yet for this member."
                  : "No visits match the selected time-of-day filter."}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredAttendance.map((att) => {
                  const period = getVisitPeriodIST(att.checkInTime);
                  const methodLabel = formatCheckInMethod(att.checkInMethod);

                  return (
                    <div
                      key={att.id}
                      className="p-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3 hover:bg-muted/25 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-xl bg-muted/60 border border-border text-primary flex items-center justify-center shrink-0">
                          {period === "Morning" ? (
                            <Sunrise className="w-4 h-4" />
                          ) : period === "Afternoon" ? (
                            <Sun className="w-4 h-4" />
                          ) : (
                            <Moon className="w-4 h-4" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-sm font-bold text-foreground truncate">
                            {formatRelativeVisitDateIST(att.checkInDate, todayStr)}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            <span className="font-medium tabular-nums text-foreground/85">
                              {formatAttendanceTimeIST(att.checkInTime)}
                            </span>
                            <span aria-hidden="true">•</span>
                            <span className="inline-flex items-center gap-1 truncate">
                              <MapPin className="w-3 h-3 shrink-0" />
                              {att.branchName || member.branchName}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
                        {period && (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                              period === "Morning"
                                ? "bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300 border-amber-500/25"
                                : period === "Afternoon"
                                ? "bg-orange-500/12 text-orange-700 [.dark_&]:text-orange-300 border-orange-500/25"
                                : "bg-indigo-500/12 text-indigo-700 [.dark_&]:text-indigo-300 border-indigo-500/25"
                            }`}
                          >
                            {period}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-semibold text-[11px] border border-border">
                          {methodLabel}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: ACTIVITY */}
      {activeTab === "activity" && (
        <div className="bg-card rounded-3xl border border-border shadow-xs overflow-hidden text-card-foreground">
          <div className="p-4 sm:p-5 border-b border-border flex items-center justify-between">
            <div className="text-sm font-bold text-foreground">
              Full Member Activity
            </div>
            <div className="text-xs text-muted-foreground font-medium">
              {activityEvents.length} events
            </div>
          </div>
          <div className="p-4 sm:p-5 space-y-2.5">
            {activityEvents.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                No activity recorded for this member yet.
              </div>
            ) : (
              activityEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-muted/35 border border-border/60 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
                        ev.type === "attendance"
                          ? "bg-blue-500/12 text-blue-600 dark:text-blue-400"
                          : ev.type === "payment"
                          ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                          : "bg-purple-500/12 text-purple-600 dark:text-purple-400"
                      }`}
                    >
                      {ev.type === "attendance" ? (
                        <Clock className="w-4 h-4" />
                      ) : ev.type === "payment" ? (
                        <IndianRupee className="w-4 h-4" />
                      ) : (
                        <Calendar className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-foreground truncate">
                        {ev.title}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {ev.subtitle}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                    {formatDate(ev.dateStr)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Quick Record Payment Modal */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-card text-card-foreground rounded-3xl max-w-md w-full p-6 shadow-2xl border border-border">
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-500/12 text-emerald-600 rounded-xl">
                  <IndianRupee className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-foreground">
                    Record Payment
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    {member.fullName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickPaymentSubmit} className="mt-4 space-y-3.5 text-xs">
              {payError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 font-semibold">
                  {payError}
                </div>
              )}

              <div>
                <label className="block font-bold text-foreground mb-1">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="Enter amount"
                  className="w-full h-10 px-3 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Method
                  </label>
                  <select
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
                    className="w-full h-10 px-3 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-foreground mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Payment reference or note"
                  className="w-full h-10 px-3 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="h-9 px-4 rounded-xl border border-border bg-muted hover:bg-muted/80 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payLoading}
                  className="h-9 px-4 rounded-xl bg-primary text-primary-foreground font-bold hover:opacity-95 disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {payLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Existing Modals */}
      <EditMemberModal
        gymId={gymId}
        member={{
          id: member.id,
          fullName: member.fullName,
          phone: member.phone,
          email: member.email,
          branchId: member.branchId,
          status: member.status,
          notes: member.notes,
          createdAt: member.createdAt,
        }}
        branches={branches}
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        onSuccess={() => router.refresh()}
      />

      <RenewMembershipModal
        gymId={gymId}
        branchId={member.branchId}
        memberId={member.id}
        memberName={member.fullName}
        currentPlanId={activeMembership?.planId}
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
        />
      )}
    </div>
  );
}
