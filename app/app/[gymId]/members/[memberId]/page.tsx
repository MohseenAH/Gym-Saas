import { notFound } from "next/navigation";
import { isCompleteRead } from "@/lib/supabase/paginate";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { getTodayIST } from "@/lib/utils";
import {
  isMissingMemberExtendedColumnError,
  type MemberGender,
} from "@/lib/member-form-utils";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";
import { MemberProfileClient } from "@/components/members/member-profile-client";
import { resolveSinglePrivateStorageUrl } from "@/lib/storage/private-urls";

interface MemberDetailPageProps {
  params: Promise<{ gymId: string; memberId: string }>;
}

export default async function MemberDetailPage({ params }: MemberDetailPageProps) {
  const { gymId, memberId } = await params;

  const authContext = await getAuthorizedActionContext({
    gymId,
    capability: "members:view",
  });

  const supabase = await createClient();

  const isTrainer = authContext.role === "trainer";
  const isStaff = authContext.role === "staff";

  // Parallel fetch: role-scoped member dossier, plans, memberships, payments, and attendance
  const [
    initialMemberRes,
    plansRes,
    membershipsRes,
    paymentsRes,
    summaryRes,
    attendanceRes,
  ] = await Promise.all([
    isTrainer
      ? supabase
          .rpc("get_trainer_members_v1", { p_gym_id: gymId, p_branch_id: null })
          .then((res) => {
            const match = ((res.data || []) as Array<{
              id: string;
              branch_id: string;
              branch_name: string | null;
              full_name: string;
              status: string;
              avatar_url: string | null;
              joining_date: string | null;
            }>).find((m) => m.id === memberId);
            return {
              data: match
                ? {
                    id: match.id,
                    branch_id: match.branch_id,
                    user_id: null,
                    full_name: match.full_name,
                    phone: "",
                    email: null,
                    avatar_url: match.avatar_url,
                    status: match.status,
                    notes: null,
                    created_at: match.joining_date || "",
                    joining_date: match.joining_date,
                    imported_at: null,
                    branches: { id: match.branch_id, name: match.branch_name || "" },
                  }
                : null,
              error: res.error,
            };
          })
      : supabase
          .from("members")
          .select(
            "id, branch_id, user_id, full_name, phone, email, avatar_url, status, notes, created_at, joining_date, imported_at, gender, date_of_birth, address, emergency_contact_name, emergency_contact_phone, branches(id, name)"
          )
          .eq("id", memberId)
          .single(),
    isTrainer
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("membership_plans")
          .select("id, name, price, duration_days")
          .eq("is_active", true),
    isTrainer
      ? supabase
          .rpc("get_trainer_membership_eligibility_v1", {
            p_gym_id: gymId,
            p_branch_id: null,
            p_member_id: memberId,
          })
          .then((res) => ({
            data: (
              (res.data || []) as Array<{
                status: string;
                start_date: string | null;
                end_date: string;
                plan_name: string | null;
              }>
            ).map((ms, idx) => ({
              id: `trainer-ms-${idx}`,
              plan_id: "",
              start_date: ms.start_date || "",
              end_date: ms.end_date,
              status: ms.status,
              agreed_fee: null,
              opening_paid_amount: null,
              opening_due_amount: null,
              notes: null,
              created_at: "",
              membership_plans: ms.plan_name ? { name: ms.plan_name, price: 0, duration_days: 30 } : null,
            })),
            error: res.error,
          }))
      : supabase
          .from("memberships")
          .select(
            "id, plan_id, start_date, end_date, status, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price, duration_days)", { count: "exact" }
          )
          .eq("member_id", memberId)
          .order("start_date", { ascending: false }),
    isTrainer
      ? Promise.resolve({ data: [], error: null })
      : isStaff
      ? supabase.rpc("get_member_payments_for_staff_v1", {
          p_gym_id: gymId,
          p_member_id: memberId,
        }, { count: "exact" })
      : supabase
          .from("payments")
          .select("id, membership_id, amount, payment_method, payment_status, payment_date, notes, created_at", { count: "exact" })
          .eq("member_id", memberId)
          .order("payment_date", { ascending: false }),
    !isTrainer && typeof supabase.rpc === "function"
      ? supabase.rpc("get_member_servicing_summary_v1", {
          p_gym_id: gymId,
          p_member_id: memberId,
        })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("attendance")
      .select("id, check_in_date, check_in_time, check_in_method, branches(name)")
      .eq("member_id", memberId)
      .order("check_in_date", { ascending: false })
      .order("check_in_time", { ascending: false })
      .limit(50),
  ]);

  let extendedProfileSupported = true;
  type MemberDossierRow = {
    id: string;
    branch_id: string;
    user_id: string | null;
    full_name: string;
    phone: string;
    email: string | null;
    avatar_url?: string | null;
    status: "active" | "inactive" | "suspended";
    notes: string | null;
    created_at: string;
    joining_date?: string | null;
    imported_at?: string | null;
    gender?: string | null;
    date_of_birth?: string | null;
    address?: string | null;
    emergency_contact_name?: string | null;
    emergency_contact_phone?: string | null;
    branches: unknown;
  };

  let member = initialMemberRes.data as MemberDossierRow | null;
  let memberError = initialMemberRes.error;

  if (memberError && isMissingMemberExtendedColumnError(memberError)) {
    extendedProfileSupported = false;
    const fallbackRes = await supabase
      .from("members")
      .select(
        "id, branch_id, user_id, full_name, phone, email, avatar_url, status, notes, created_at, joining_date, imported_at, branches(id, name)"
      )
      .eq("id", memberId)
      .single();
    member = fallbackRes.data as MemberDossierRow | null;
    memberError = fallbackRes.error;
  }

  if (memberError || !member) {
    notFound();
  }

  const gym = authContext.gym;
  const branches = authContext.branches;
  const plans = plansRes.data || [];
  const rawMemberships = membershipsRes.data || [];
  const paymentsReady = !isTrainer && isCompleteRead(paymentsRes);
  interface ServicingSummaryRow {
    membership_id: string;
    plan_id: string;
    plan_name: string;
    catalog_price: number | string;
    duration_days: number;
    start_date: string;
    end_date: string;
    status: string;
    agreed_fee?: number | string | null;
    opening_paid_amount?: number | string | null;
    opening_due_amount?: number | string | null;
    verified_paid_total: number | string;
    remaining_due: number | string | null;
    is_balance_known: boolean;
    is_imported: boolean;
    is_transferred_contract?: boolean;
    created_at?: string;
  }

  const summaryRows =
    !isTrainer && Array.isArray(summaryRes?.data)
      ? (summaryRes.data as ServicingSummaryRow[])
      : [];
  const summaryReadError = Boolean(!isTrainer && summaryRes?.error);
  const rawPayments = paymentsReady ? paymentsRes.data ?? [] : [];
  const rawAttendance = attendanceRes.data || [];
  const hasFinancialReadError =
    !isCompleteRead(membershipsRes) || !isCompleteRead(paymentsRes) || summaryReadError;
  const hasReadError = Boolean(
    plansRes.error || hasFinancialReadError || attendanceRes.error
  );

  interface RawMemberMembership {
    id: string;
    plan_id: string;
    start_date: string;
    end_date: string;
    status: string;
    agreed_fee?: number | string | null;
    is_imported: boolean;
    opening_paid_amount?: number | string | null;
    opening_due_amount?: number | string | null;
    notes?: string | null;
    created_at: string;
    membership_plans: { name: string; price: number; duration_days: number } | null;
  }

  const todayStr = getTodayIST();

  const formattedMemberships = ((rawMemberships as unknown as RawMemberMembership[]) || []).map((m) => {
    const lifecycle = classifyMembershipLifecycle({
      status: m.status,
      startDate: m.start_date,
      endDate: m.end_date,
      todayIST: todayStr,
    });
    return {
      id: m.id,
      planId: m.plan_id,
      planName: m.membership_plans?.name || "Standard Membership",
      planPrice:
        m.agreed_fee !== null && m.agreed_fee !== undefined
          ? Number(m.agreed_fee)
          : Number(m.membership_plans?.price || 0),
      catalogPrice: Number(m.membership_plans?.price || 0),
      durationDays: Number(m.membership_plans?.duration_days || 30),
      startDate: m.start_date,
      endDate: m.end_date,
      status:
        lifecycle.status === "expired" && m.status === "active"
          ? "expired"
          : m.status,
      isUpcoming: lifecycle.isUpcoming,
      isMigrated: m.is_imported,
      agreedFee: m.agreed_fee,
      openingPaidAmount: m.opening_paid_amount,
      openingDueAmount: m.opening_due_amount,
      notes: m.notes,
      createdAt: m.created_at,
    };
  });

  for (const s of summaryRows) {
    if (!formattedMemberships.some((m) => m.id === s.membership_id)) {
      const lifecycle = classifyMembershipLifecycle({
        status: s.status,
        startDate: s.start_date,
        endDate: s.end_date,
        todayIST: todayStr,
      });
      formattedMemberships.push({
        id: s.membership_id,
        planId: s.plan_id,
        planName: s.plan_name || "Standard Membership",
        planPrice:
          s.agreed_fee !== null && s.agreed_fee !== undefined
            ? Number(s.agreed_fee)
            : Number(s.catalog_price || 0),
        catalogPrice: Number(s.catalog_price || 0),
        durationDays: Number(s.duration_days || 30),
        startDate: s.start_date,
        endDate: s.end_date,
        status:
          lifecycle.status === "expired" && s.status === "active"
            ? "expired"
            : s.status,
        isUpcoming: lifecycle.isUpcoming,
        isMigrated: Boolean(s.is_imported),
        agreedFee: s.agreed_fee ?? null,
        openingPaidAmount: s.opening_paid_amount ?? null,
        openingDueAmount: s.opening_due_amount ?? null,
        notes: null,
        createdAt: s.created_at || "",
      });
    }
  }

  // Find current active contract first, then upcoming future contract
  const rawCurrent =
    formattedMemberships.find(
      (m) => m.status === "active" && !m.isUpcoming && m.endDate >= todayStr
    ) || formattedMemberships.find((m) => m.status === "active" && m.isUpcoming);

  let activeMembership = null;
  if (rawCurrent) {
    const lifecycle = classifyMembershipLifecycle({
      status: rawCurrent.status,
      startDate: rawCurrent.startDate,
      endDate: rawCurrent.endDate,
      todayIST: todayStr,
    });
    activeMembership = {
      id: rawCurrent.id,
      planId: rawCurrent.planId,
      planName: rawCurrent.planName,
      planPrice: rawCurrent.planPrice,
      durationDays: rawCurrent.durationDays,
      startDate: rawCurrent.startDate,
      endDate: rawCurrent.endDate,
      status: rawCurrent.status,
      daysLeft: lifecycle.daysLeft,
      isUpcoming: lifecycle.isUpcoming,
      daysUntilStart: lifecycle.daysUntilStart,
    };
  }

  interface RawMemberPayment {
    id: string;
    membership_id?: string | null;
    amount: number | string;
    payment_method: string;
    payment_status: string;
    payment_date: string;
    notes?: string | null;
    created_at?: string;
  }

  const formattedPayments = ((rawPayments as unknown as RawMemberPayment[]) || []).map((p) => ({
    id: p.id,
    membershipId: p.membership_id,
    amount: Number(p.amount),
    paymentMethod: p.payment_method,
    paymentStatus: p.payment_status,
    paymentDate: p.payment_date,
    notes: p.notes,
    createdAt: p.created_at,
  }));

  const confirmedPayments = formattedPayments.filter(
    (p) => p.paymentStatus === "paid" || p.paymentStatus === "partial"
  );
  const directConfirmedTotal = confirmedPayments.reduce((acc, curr) => acc + curr.amount, 0);
  const hasTransferredSummaryContracts = summaryRows.some((s) => s.is_transferred_contract);
  const summaryPaidTotal = roundMoney(
    summaryRows.reduce((acc, s) => acc + Number(s.verified_paid_total || 0), 0)
  );
  const totalPaid = !paymentsReady || hasFinancialReadError
    ? null
    : hasTransferredSummaryContracts
      ? summaryPaidTotal
      : directConfirmedTotal;

  const memberImportedAt = member.imported_at ?? null;
  const memberJoiningDate = member.joining_date ?? null;

  // Derive dues across active and expired contracts without dropping expired unpaid balances
  // or treating unknown migration balances as zero. Fail closed if financial queries errored.
  let knownPositiveDuesSum = 0;
  let hasKnownBalanceContract = false;
  let hasUnknownContract = false;
  const duesByContract = new Map<string, number>();

  if (paymentsReady && !hasFinancialReadError) {
    if (summaryRows.length > 0) {
      for (const s of summaryRows) {
        if (s.status === "cancelled") continue;
        if (s.is_balance_known && s.remaining_due !== null) {
          const rem = roundMoney(Number(s.remaining_due));
          duesByContract.set(s.membership_id, rem);
          hasKnownBalanceContract = true;
          knownPositiveDuesSum += rem;
        } else {
          hasUnknownContract = true;
        }
      }
    } else {
      for (const contract of formattedMemberships) {
        if (contract.status === "cancelled") continue;
        const paidForContract = confirmedPayments
          .filter((p) => p.membershipId === contract.id)
          .reduce((acc, curr) => acc + curr.amount, 0);
        const financials = computeMembershipFinancials({
          isMigrated: contract.isMigrated,
          agreedFee: contract.agreedFee,
          openingPaidAmount: contract.openingPaidAmount,
          openingDueAmount: contract.openingDueAmount,
          planPrice: contract.catalogPrice,
          verifiedPaymentsTotal: paidForContract,
          memberImportedAt,
          membershipCreatedAt: contract.createdAt,
          membershipNotes: contract.notes,
        });
        if (financials.isBalanceKnown && financials.currentDue !== null) {
          duesByContract.set(contract.id, financials.currentDue);
          hasKnownBalanceContract = true;
          knownPositiveDuesSum += financials.currentDue;
        } else {
          hasUnknownContract = true;
        }
      }
    }
  }

  const isBalanceKnown =
    paymentsReady && !hasFinancialReadError && (knownPositiveDuesSum > 0 || !hasUnknownContract);
  const outstandingDues =
    !hasFinancialReadError && hasKnownBalanceContract
      ? roundMoney(knownPositiveDuesSum)
      : 0;

  interface RawMemberAttendance {
    id: string;
    check_in_date: string;
    check_in_time: string;
    check_in_method: string;
    branches?: { name?: string } | null;
  }

  const formattedAttendance = ((rawAttendance as unknown as RawMemberAttendance[]) || []).map((a) => ({
    id: a.id,
    checkInDate: a.check_in_date,
    checkInTime: a.check_in_time,
    checkInMethod: a.check_in_method,
    branchName: a.branches?.name,
  }));

  const currentMonthPrefix = todayStr.slice(0, 7);
  const currentMonthAttendance = formattedAttendance.filter((a) =>
    a.checkInDate.startsWith(currentMonthPrefix)
  ).length;

  const memberBranch = member.branches as unknown as { name?: string } | null;

  const memberAvatarUrl = await resolveSinglePrivateStorageUrl(
    "member-avatars",
    member.avatar_url
  );

  return (
    <div className="max-w-7xl mx-auto pb-12 space-y-4">
      {hasReadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          Some member records are incomplete. Refresh to retry.
        </div>
      )}
      <MemberProfileClient
        gymId={gymId}
        gymName={gym?.name || "GymApra Fitness Club"}
        gymPhone={gym?.phone || undefined}
        todayStr={todayStr}
        permissions={{
          canManageMembers: hasCapability(authContext.role, "members:manage"),
          canRecordPayments: hasCapability(authContext.role, "payments:record"),
          canRecordAttendance: hasCapability(authContext.role, "attendance:record"),
          canOverrideAttendance: hasCapability(authContext.role, "attendance:override"),
        }}
        member={{
          id: member.id,
          fullName: member.full_name,
          phone: member.phone,
          email: member.email,
          avatarUrl: memberAvatarUrl,
          branchId: member.branch_id,
          branchName: memberBranch?.name || "Main Branch",
          status: member.status,
          notes: member.notes,
          createdAt: member.created_at,
          joiningDate: memberJoiningDate,
          importedAt: memberImportedAt,
          gender: (member.gender as MemberGender | null | undefined) ?? null,
          dateOfBirth: member.date_of_birth ?? null,
          address: member.address ?? null,
          emergencyContactName: member.emergency_contact_name ?? null,
          emergencyContactPhone: member.emergency_contact_phone ?? null,
          extendedProfileSupported,
          userId: member.user_id,
        }}
        branches={(branches || []).map((b: { id: string; name: string }) => ({ id: b.id, name: b.name }))}
        plans={(plans || []).map((p) => ({
          id: p.id,
          name: p.name,
          price: Number(p.price),
          durationDays: p.duration_days,
        }))}
        activeMembership={activeMembership}
        memberships={formattedMemberships.map((m) => ({
          id: m.id,
          planId: m.planId,
          planName: m.planName,
          planPrice: m.planPrice,
          agreedFee:
            m.agreedFee !== null && m.agreedFee !== undefined
              ? Number(m.agreedFee)
              : null,
          currentDue: duesByContract.get(m.id) ?? null,
          isImported: m.isMigrated,
          openingPaidAmount:
            m.openingPaidAmount !== null && m.openingPaidAmount !== undefined
              ? Number(m.openingPaidAmount)
              : null,
          durationDays: m.durationDays,
          startDate: m.startDate,
          endDate: m.endDate,
          status: m.status,
          notes: m.notes,
          createdAt: m.createdAt,
        }))}
        payments={formattedPayments}
        attendance={formattedAttendance}
        totalPaid={totalPaid}
        outstandingDues={outstandingDues}
        isBalanceKnown={isBalanceKnown}
        financialReadError={hasFinancialReadError}
        totalWorkouts={formattedAttendance.length}
        currentMonthAttendance={currentMonthAttendance}
      />
    </div>
  );
}
