import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import { NOTICES_ENABLED } from "@/lib/navigation/app-nav";
import { hasNoticeBranchScope } from "@/lib/validations/notices";
import {
  NoticesBoardClient,
  type StaffNoticeItem,
} from "@/components/notices/notices-board-client";

interface NoticesPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string }>;
}

export default async function NoticesPage({
  params,
  searchParams,
}: NoticesPageProps) {
  const { gymId: requestedGymId } = await params;
  if (!NOTICES_ENABLED) {
    redirect(`/app/${requestedGymId}/dashboard`);
  }

  const [{ gymId }, resolvedSearchParams, cookieStore, authContext] =
    await Promise.all([
      params,
      searchParams ? searchParams : Promise.resolve({} as { branchId?: string }),
      cookies(),
      params.then(({ gymId: id }) =>
        getAuthorizedActionContext({ gymId: id, capability: "notices:view" })
      ),
    ]);

  const cookieBranch = cookieStore.get(`gymapra_branch_${gymId}`)?.value;
  const requestedBranchId =
    resolvedSearchParams.branchId !== undefined
      ? resolvedSearchParams.branchId
      : cookieBranch;

  const branchContext = resolveBranchContext({
    role: authContext.role,
    authorizedBranchIds: authContext.branchIds,
    requestedBranchId,
  });

  const supabase = await createClient();

  const [{ data: allNoticesData }, { data: staffUsersData }] =
    await Promise.all([
      supabase
        .from("notices")
        .select(
          "id, gym_id, branch_id, title, content, priority, is_active, published_at, expires_at, created_by, branches(name)"
        )
        .eq("gym_id", gymId)
        .order("published_at", { ascending: false }),
      supabase
        .from("gym_users")
        .select("user_id, role, profiles(full_name)")
        .eq("gym_id", gymId),
    ]);

  const staffNameMap = new Map<string, string>();
  for (const row of staffUsersData || []) {
    const prof = row.profiles as unknown as { full_name?: string | null } | null;
    if (row.user_id && prof?.full_name) {
      staffNameMap.set(row.user_id, prof.full_name);
    }
  }

  const canManage = hasCapability(authContext.role, "notices:manage");
  const allowGymWide =
    authContext.role === "owner" || authContext.role === "partner";
  const accessibleBranchSet = new Set(
    authContext.accessibleBranches.map((b) => b.id)
  );

  const visibleNotices: StaffNoticeItem[] = (allNoticesData || [])
    .filter((notice) => {
      // Branch authorization: only show gym-wide (branch_id === null) or authorized branch notices
      if (
        !allowGymWide &&
        notice.branch_id &&
        !accessibleBranchSet.has(notice.branch_id)
      ) {
        return false;
      }
      // Header branch selector filter: include matching branch + gym-wide announcements
      if (branchContext.selectedBranchId) {
        if (
          notice.branch_id &&
          notice.branch_id !== branchContext.selectedBranchId
        ) {
          return false;
        }
      }
      return true;
    })
    .map((notice) => {
      const branchRel = notice.branches as unknown as { name?: string } | null;
      return {
        id: notice.id,
        branchId: notice.branch_id,
        branchName: branchRel?.name || "All Branches (Gym-Wide)",
        title: notice.title,
        content: notice.content,
        priority: notice.priority as StaffNoticeItem["priority"],
        isActive: Boolean(notice.is_active),
        publishedAt: notice.published_at,
        expiresAt: notice.expires_at,
        createdByName: notice.created_by
          ? staffNameMap.get(notice.created_by) || null
          : null,
        canModify:
          canManage && hasNoticeBranchScope(authContext, notice.branch_id),
      };
    });

  return (
    <NoticesBoardClient
      gymId={gymId}
      branches={authContext.accessibleBranches.map((b) => ({
        id: b.id,
        name: b.name,
      }))}
      notices={visibleNotices}
      canManage={canManage}
      allowGymWide={allowGymWide}
    />
  );
}
