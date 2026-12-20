import { createClient, getCachedUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Calendar } from "lucide-react";
import { PayDuesModal } from "@/components/portal/pay-dues-modal";
import { PortalPaymentsClient } from "@/components/portal/portal-payments-client";
import { getTodayIST } from "@/lib/utils";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";

interface BranchRelation {
  name: string;
  address?: string | null;
  city?: string | null;
  gyms: {
    name: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
  } | null;
}

interface PlanRelation {
  name: string;
  price: number;
}

interface PaymentsPageProps {
  params: Promise<{ gymId: string }>;
}

export default async function MemberPaymentsPage({ params }: PaymentsPageProps) {
  const { gymId } = await params;
  const user = await getCachedUser();
  const supabase = await createClient();

  if (!user) {
    redirect(`/login?redirect=/portal/${gymId}/payments`);
  }

  const { data: member } = await supabase
    .from("members")
    .select(
      "id, full_name, phone, email, avatar_url, branch_id, imported_at, branches!inner(gym_id, name, address, city, gyms(name, phone, email, address))"
    )
    .eq("user_id", user.id)
    .eq("branches.gym_id", gymId)
    .eq("status", "active")
    .maybeSingle();

  if (!member) {
    const receiptsRes =
      typeof supabase.rpc === "function"
        ? await supabase.rpc("get_member_receipts_v1", { p_gym_id: gymId })
        : { data: null, error: { message: "Receipt service unavailable" } };

    if (receiptsRes.error || !Array.isArray(receiptsRes.data)) {
      redirect("/select-workspace");
    }

    interface AllowlistedReceiptRow {
      payment_id: string;
      receipt_number: string;
      gym_name: string;
      plan_name: string;
      membership_start_date: string | null;
      membership_end_date: string | null;
      amount: number | string;
      currency: string;
      payment_date: string;
      payment_method: string;
      payment_status: string;
    }

    const allowlistedRows = receiptsRes.data as AllowlistedReceiptRow[];
    const displayGymName = allowlistedRows[0]?.gym_name || "Gym";
    const safeReceipts = allowlistedRows.map((r) => ({
      id: r.payment_id,
      receiptNumber: r.receipt_number,
      amount: Number(r.amount),
      currency: r.currency || "INR",
      paymentMethod: r.payment_method,
      paymentStatus: r.payment_status,
      paymentDate: r.payment_date,
      planName: r.plan_name,
      membershipStartDate: r.membership_start_date || undefined,
      membershipEndDate: r.membership_end_date || undefined,
    }));

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-black text-foreground tracking-tight">
            Historical Payment Receipts
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Read-only receipt archive for your past transactions. Contact the gym front desk to reactivate your membership.
          </p>
        </div>

        <PortalPaymentsClient
          gymName={displayGymName}
          payments={safeReceipts}
          readOnlyReceiptsOnly={true}
        />
      </div>
    );
  }

  const branchData = member.branches as unknown as BranchRelation | null;
  const gymName = branchData?.gyms?.name || "Gym";
  const gymPhone = branchData?.gyms?.phone || undefined;
  const gymEmail = branchData?.gyms?.email || undefined;
  const gymAddress =
    branchData?.gyms?.address || branchData?.address || undefined;
  const branchName = branchData?.name || "Main Branch";

  // Parallel fetch: member contracts and payment receipts
  const todayIST = getTodayIST();
  const [membershipsRes, paymentsRes] = await Promise.all([
    supabase
      .from("memberships")
      .select(
        "id, start_date, end_date, status, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price)"
      )
      .eq("member_id", member.id)
      .in("status", ["active", "expired"])
      .order("end_date", { ascending: false }),
    supabase
      .from("payments")
      .select(
        "id, membership_id, amount, payment_method, payment_status, payment_date, notes, created_at, memberships(id, start_date, end_date, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price))"
      )
      .eq("member_id", member.id)
      .order("payment_date", { ascending: false }),
  ]);

  const candidateMemberships = membershipsRes.data || [];
  const membership =
    candidateMemberships.find(
      (m) => m.status === "active" && (!m.start_date || m.start_date <= todayIST) && m.end_date >= todayIST
    ) ||
    candidateMemberships.find((m) => m.status === "active" && m.start_date > todayIST) ||
    candidateMemberships[0] ||
    null;
  const allPayments = paymentsRes.data || [];

  const verifiedPaidByMembership = new Map<string, number>();
  for (const p of allPayments) {
    if (
      p.membership_id &&
      (p.payment_status === "paid" || p.payment_status === "partial")
    ) {
      verifiedPaidByMembership.set(
        p.membership_id,
        (verifiedPaidByMembership.get(p.membership_id) || 0) + Number(p.amount || 0)
      );
    }
  }

  const planData = membership?.membership_plans as unknown as PlanRelation | null;
  const planName = planData?.name;
  const memberImportedAt = (member as { imported_at?: string | null }).imported_at;

  const hasPortalBillingError = Boolean(membershipsRes.error || paymentsRes.error);
  let knownPositiveDuesSum = 0;
  let hasKnownContract = false;
  let hasUnknownContract = false;
  if (!hasPortalBillingError) {
    for (const contract of candidateMemberships) {
      const cPlan = contract.membership_plans as unknown as PlanRelation | null;
      const f = computeMembershipFinancials({
        isMigrated: contract.is_imported,
        agreedFee: (contract as { agreed_fee?: number | string | null }).agreed_fee,
        openingPaidAmount: (contract as { opening_paid_amount?: number | string | null }).opening_paid_amount,
        openingDueAmount: (contract as { opening_due_amount?: number | string | null }).opening_due_amount,
        planPrice: cPlan?.price ?? null,
        verifiedPaymentsTotal: verifiedPaidByMembership.get(contract.id) || 0,
        memberImportedAt,
        membershipCreatedAt: (contract as { created_at?: string | null }).created_at,
        membershipNotes: (contract as { notes?: string | null }).notes,
      });
      if (f.isBalanceKnown && f.currentDue !== null) {
        hasKnownContract = true;
        knownPositiveDuesSum += f.currentDue;
      } else {
        hasUnknownContract = true;
      }
    }
  }
  const isPortalBalanceKnown =
    !hasPortalBillingError &&
    ((hasKnownContract && knownPositiveDuesSum > 0) || !hasUnknownContract);
  const payDueAmount =
    !hasPortalBillingError && hasKnownContract && knownPositiveDuesSum > 0
      ? roundMoney(knownPositiveDuesSum)
      : null;
  const activeLifecycle = membership
    ? classifyMembershipLifecycle({
        status: membership.status,
        startDate: membership.start_date,
        endDate: membership.end_date,
        todayIST,
      })
    : null;

  const formattedPayments = allPayments.map((p) => {
    const pMem = p.memberships as unknown as {
      id?: string;
      start_date?: string | null;
      end_date?: string | null;
      agreed_fee?: number | string | null;
      is_imported: boolean;
      opening_paid_amount?: number | string | null;
      opening_due_amount?: number | string | null;
      notes?: string | null;
      created_at?: string | null;
      membership_plans?: { name?: string; price?: number | string } | null;
    } | null;
    const derivedFinancials =
      pMem && p.membership_id
        ? computeMembershipFinancials({
            isMigrated: pMem.is_imported,
            agreedFee: pMem.agreed_fee,
            openingPaidAmount: pMem.opening_paid_amount,
            openingDueAmount: pMem.opening_due_amount,
            planPrice: pMem.membership_plans?.price ?? null,
            verifiedPaymentsTotal: verifiedPaidByMembership.get(p.membership_id) || 0,
            memberImportedAt,
            membershipCreatedAt: pMem.created_at,
            membershipNotes: pMem.notes,
          })
        : null;
    const utrMatch = p.notes?.match(/utr[:\s#-]+([A-Za-z0-9_-]+)/i);
    return {
      id: p.id,
      amount: Number(p.amount),
      paymentMethod: p.payment_method,
      paymentStatus: p.payment_status,
      paymentDate: p.payment_date,
      createdAt: p.created_at,
      utr: utrMatch?.[1]?.trim() || undefined,
      planName: pMem?.membership_plans?.name || undefined,
      membershipStartDate: pMem?.start_date || undefined,
      membershipEndDate: pMem?.end_date || undefined,
      outstandingDues:
        derivedFinancials && derivedFinancials.currentDue !== null
          ? derivedFinancials.currentDue
          : undefined,
      notes: p.notes,
    };
  });

  return (
    <div className="space-y-6">
      {hasPortalBillingError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          Unable to load your complete billing or payment history right now. Please refresh or check with the gym front desk.
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground tracking-tight">Payments & Invoices</h1>
          <p className="text-xs text-muted-foreground mt-1">
            View past membership receipts, print invoices, and pay upcoming dues
          </p>
        </div>
        <PayDuesModal
          gymId={gymId}
          branchId={member.branch_id}
          memberId={member.id}
          membershipId={membership?.id || null}
          gymName={gymName}
          planName={planName}
          amount={payDueAmount}
          isBalanceKnown={isPortalBalanceKnown}
        />
      </div>

      {/* Current Membership Plan Card */}
      {membership && (
        <div className="bg-card p-5 rounded-3xl border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-primary/10 text-primary rounded-2xl">
              <Calendar className="w-6 h-6" />
            </div>
            <div>
              <div className="text-sm font-bold text-foreground">{planName}</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                {activeLifecycle?.isUpcoming
                  ? `Starts ${membership.start_date} · Valid until ${membership.end_date}`
                  : activeLifecycle?.isExpired
                    ? `Expired on ${membership.end_date}`
                    : `Active until ${membership.end_date}`}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 bg-emerald-500/10 text-emerald-500 rounded-full text-xs font-bold border border-emerald-500/20 uppercase tracking-wider">
              {activeLifecycle?.isUpcoming
                ? "Upcoming Plan"
                : activeLifecycle?.isExpired
                  ? "Expired Plan"
                  : "Active Plan"}
            </span>
          </div>
        </div>
      )}

      {/* Past Receipts Feed with ReceiptModal */}
      <PortalPaymentsClient
        gymName={gymName}
        gymPhone={gymPhone}
        gymEmail={gymEmail}
        gymAddress={gymAddress}
        branchName={branchName}
        memberId={member.id}
        memberName={member.full_name}
        memberPhone={member.phone}
        memberEmail={member.email || undefined}
        memberAvatarUrl={member.avatar_url || undefined}
        planName={planName}
        payments={formattedPayments}
      />
    </div>
  );
}