import { createClient, getCachedUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Bell, Flame, AlertTriangle, Info, Calendar } from "lucide-react";
import { formatDate } from "@/lib/utils";
import { isNoticeExpired } from "@/lib/validations/notices";

interface NoticesPageProps {
  params: Promise<{ gymId: string }>;
}

function getCurrentTimeSnapshot() {
  const now = new Date();
  return { nowMs: now.getTime(), nowIso: now.toISOString() };
}

export default async function MemberNoticesPage({ params }: NoticesPageProps) {
  const { gymId } = await params;
  const [user, supabase] = await Promise.all([getCachedUser(), createClient()]);

  if (!user) {
    return (
      <div className="p-8 text-center text-xs text-muted-foreground font-medium">
        Please sign in to view gym notices.
      </div>
    );
  }

  const { data: member } = await supabase
    .from("members")
    .select("id, branch_id, branches!inner(gym_id, name)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .eq("branches.gym_id", gymId)
    .maybeSingle();

  if (!member) {
    const workspacesRes =
      typeof supabase.rpc === "function"
        ? await supabase.rpc("get_member_receipt_workspaces_v1")
        : { data: [], error: null };
    const isInactive = ((workspacesRes.data || []) as Array<{ gym_id: string; member_status: string }>).some(
      (w) => w.gym_id === gymId && w.member_status === "inactive"
    );
    redirect(isInactive ? `/portal/${gymId}/payments` : "/select-workspace");
  }

  const { nowMs, nowIso } = getCurrentTimeSnapshot();

  const { data: notices } = await supabase
    .from("notices")
    .select("id, branch_id, title, content, priority, published_at, expires_at, branches(name)")
    .eq("gym_id", gymId)
    .eq("is_active", true)
    .lte("published_at", nowIso)
    .or(`branch_id.is.null,branch_id.eq.${member.branch_id}`)
    .order("published_at", { ascending: false });

  const allNotices = (notices || []).filter((n) => {
    const branchMatch = !n.branch_id || n.branch_id === member.branch_id;
    const publishedMatch = new Date(n.published_at).getTime() <= nowMs;
    return branchMatch && publishedMatch && !isNoticeExpired(n.expires_at, nowMs);
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-foreground tracking-tight">Gym Notice Board</h1>
        <p className="text-xs text-muted-foreground mt-1">
          Official announcements, holiday schedules, and updates from gym management
        </p>
      </div>

      <div className="space-y-3">
        {allNotices.length === 0 ? (
          <div className="bg-card p-12 text-center rounded-3xl border border-border shadow-xs">
            <div className="w-12 h-12 bg-primary/10 text-primary rounded-full flex items-center justify-center mx-auto mb-3">
              <Bell className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-foreground">No Announcements Right Now</h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
              Check back later for news, fitness workshops, and schedule updates.
            </p>
          </div>
        ) : (
          allNotices.map((n) => {
            const isUrgent = n.priority === "urgent";
            const isImportant = n.priority === "important";
            const branchRel = n.branches as unknown as { name?: string } | null;

            return (
              <div
                key={n.id}
                className={`bg-card p-5 rounded-3xl border shadow-xs transition-all ${
                  isUrgent
                    ? "border-destructive-border bg-destructive-bg"
                    : isImportant
                      ? "border-warning-border bg-warning-bg"
                      : "border-border"
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`p-2.5 rounded-2xl shrink-0 mt-0.5 border ${
                      isUrgent
                        ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                        : isImportant
                          ? "bg-warning-bg text-warning-foreground border-warning-border"
                          : "bg-accent text-accent-foreground border-border"
                    }`}
                  >
                    {isUrgent ? (
                      <Flame className="w-5 h-5" />
                    ) : isImportant ? (
                      <AlertTriangle className="w-5 h-5" />
                    ) : (
                      <Info className="w-5 h-5" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-foreground">{n.title}</h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                          isUrgent
                            ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                            : isImportant
                              ? "bg-warning-bg text-warning-foreground border-warning-border"
                              : "bg-muted text-muted-foreground border-border"
                        }`}
                      >
                        {n.priority}
                      </span>
                      <span className="px-2.5 py-0.5 bg-muted text-muted-foreground border border-border rounded-full text-[10px] font-semibold">
                        {branchRel?.name || "All Branches"}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground mt-2 leading-relaxed whitespace-pre-line break-words">
                      {n.content}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground mt-3">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        Posted {formatDate(n.published_at)}
                      </span>
                      {n.expires_at && (
                        <span>Valid until {formatDate(n.expires_at)}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
