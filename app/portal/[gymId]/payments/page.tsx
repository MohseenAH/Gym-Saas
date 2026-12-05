import { createClient, getCachedUser } from "@/lib/supabase/server";
import { Calendar } from "lucide-react";
import { PayDuesModal } from "@/components/portal/pay-dues-modal";
import { PortalPaymentsClient } from "@/components/portal/portal-payments-client";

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

  const { data: member } = await supabase
    .from("members")
    .select(
      "id, full_name, phone, email, avatar_url, branch_id, branches(name, address, city, gyms(name, phone, email, address))"
    )
    .eq("user_id", user?.id)
    .single();

  if (!member) {
    return (
      <div className="p-8 text-center text-xs text-muted-foreground font-medium">
        Member record not found.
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

  // Parallel fetch: active membership and payment receipts
  const [membershipRes, paymentsRes] = await Promise.all([
    supabase
      .from("memberships")
      .select("id, start_date, end_date, pending_dues, status, membership_plans(name, price)")
      .eq("member_id", member.id)
      .eq("status", "active")
      .maybeSingle(),
    supabase
      .from("payments")
      .select(
        "id, amount, payment_method, payment_status, payment_date, notes, created_at, memberships(start_date, end_date, pending_dues, membership_plans(name))"
      )
      .eq("member_id", member.id)
      .order("payment_date", { ascending: false }),
  ]);

  const membership = membershipRes.data;
  const allPayments = paymentsRes.data || [];
  const planData = membership?.membership_plans as unknown as PlanRelation | null;
  const planName = planData?.name;
  const planPrice = Number(planData?.price || 0);

  const formattedPayments = allPayments.map((p) => {
    const pMem = p.memberships as unknown as {
      start_date?: string | null;
      end_date?: string | null;
      pending_dues?: number | null;
      membership_plans?: { name?: string } | null;
    } | null;
    const utrMatch = p.notes?.match(/utr[:\s#-]+([A-Za-z0-9_-]+)/i);
    return {
      id: p.id,
      amount: Number(p.amount),
      paymentMethod: p.payment_method,
      paymentStatus: p.payment_status,
      paymentDate: p.payment_date,
      createdAt: p.created_at,
      utr: utrMatch?.[1]?.trim() || undefined,
      planName: pMem?.membership_plans?.name || planName,
      membershipStartDate: pMem?.start_date || undefined,
      membershipEndDate: pMem?.end_date || undefined,
      outstandingDues:
        pMem?.pending_dues !== undefined && pMem?.pending_dues !== null
          ? Number(pMem.pending_dues)
          : undefined,
      notes: p.notes,
    };
  });

  return (
    <div className="space-y-6">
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
          amount={planPrice > 0 ? planPrice : 1500}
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
                Active until {membership.end_date}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 bg-emerald-500/10 text-emerald-500 rounded-full text-xs font-bold border border-emerald-500/20 uppercase tracking-wider">
              Active Plan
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