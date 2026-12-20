"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  AlertTriangle,
  Info,
  Flame,
  Trash2,
  Eye,
  EyeOff,
  Edit2,
  Search,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import {
  CreateNoticeModal,
  NoticeFormModal,
  type NoticeBranchOption,
  type EditableNoticeItem,
} from "@/components/notices/create-notice-modal";
import {
  toggleNoticeAction,
  deleteNoticeAction,
} from "@/lib/actions/notices";
import { isNoticeExpired } from "@/lib/validations/notices";
import { formatDate } from "@/lib/utils";

export interface StaffNoticeItem {
  id: string;
  branchId: string | null;
  branchName: string;
  title: string;
  content: string;
  priority: "normal" | "important" | "urgent";
  isActive: boolean;
  publishedAt: string;
  expiresAt: string | null;
  createdByName?: string | null;
  canModify: boolean;
}

interface NoticesBoardClientProps {
  gymId: string;
  branches: NoticeBranchOption[];
  notices: StaffNoticeItem[];
  canManage: boolean;
  allowGymWide: boolean;
}

type NoticeFilterTab = "active" | "archived_expired" | "all";

export function NoticesBoardClient({
  gymId,
  branches,
  notices,
  canManage,
  allowGymWide,
}: NoticesBoardClientProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  const [filterTab, setFilterTab] = useState<NoticeFilterTab>("active");
  const [searchQuery, setSearchQuery] = useState("");
  const [editingNotice, setEditingNotice] =
    useState<EditableNoticeItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const counts = notices.reduce(
    (acc, n) => {
      const expired = isNoticeExpired(n.expiresAt);
      if (n.isActive && !expired) {
        acc.active += 1;
      } else {
        acc.archivedOrExpired += 1;
      }
      return acc;
    },
    { active: 0, archivedOrExpired: 0 }
  );

  const visibleNotices = notices.filter((n) => {
    const expired = isNoticeExpired(n.expiresAt);
    const isCurrentlyLive = n.isActive && !expired;

    if (filterTab === "active" && !isCurrentlyLive) return false;
    if (filterTab === "archived_expired" && isCurrentlyLive) return false;

    if (!normalizedQuery) return true;
    return (
      n.title.toLowerCase().includes(normalizedQuery) ||
      n.content.toLowerCase().includes(normalizedQuery) ||
      n.branchName.toLowerCase().includes(normalizedQuery)
    );
  });

  async function handleToggle(notice: StaffNoticeItem) {
    if (busyId || !canManage || !notice.canModify) return;
    setBusyId(notice.id);
    setBanner(null);

    try {
      const res = await toggleNoticeAction({
        gymId,
        noticeId: notice.id,
        isActive: !notice.isActive,
      });
      if (!res || !res.success) {
        setBanner({
          type: "error",
          text: res?.error || "Failed to update notice status",
        });
      } else {
        setBanner({
          type: "success",
          text: !notice.isActive
            ? `Notice "${notice.title}" reactivated.`
            : `Notice "${notice.title}" archived.`,
        });
        startTransition(() => router.refresh());
      }
    } catch (err: unknown) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update notice",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(notice: StaffNoticeItem) {
    if (busyId || !canManage || !notice.canModify) return;
    setBusyId(notice.id);
    setBanner(null);

    try {
      const res = await deleteNoticeAction({
        gymId,
        noticeId: notice.id,
      });
      if (!res || !res.success) {
        setBanner({
          type: "error",
          text: res?.error || "Failed to delete notice",
        });
      } else {
        setConfirmDeleteId(null);
        setBanner({
          type: "success",
          text: `Notice "${notice.title}" removed.`,
        });
        startTransition(() => router.refresh());
      }
    } catch (err: unknown) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete notice",
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground tracking-tight">
            Gym Notice Board
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Broadcast operational updates, holiday schedules, and notices to member portals
          </p>
        </div>
        {canManage && (
          <CreateNoticeModal
            gymId={gymId}
            branches={branches}
            allowGymWide={allowGymWide}
            onCreated={(msg) => setBanner({ type: "success", text: msg })}
          />
        )}
      </div>

      {banner && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-[var(--radius)] border text-xs font-semibold flex items-center justify-between gap-2 ${
            banner.type === "success"
              ? "bg-success-bg border-success-border text-success-foreground"
              : "bg-destructive-bg border-destructive-border text-destructive-foreground"
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {banner.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="underline hover:opacity-80 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-muted border border-border self-start">
          <button
            type="button"
            onClick={() => setFilterTab("active")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filterTab === "active"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Active ({counts.active})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab("archived_expired")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filterTab === "archived_expired"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Archived &amp; Expired ({counts.archivedOrExpired})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filterTab === "all"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            All ({notices.length})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search notices..."
            aria-label="Search notices"
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-card border border-input text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-ring"
          />
        </div>
      </div>

      {/* Notice Cards */}
      <div className="space-y-3">
        {visibleNotices.length === 0 ? (
          <div className="bg-card p-10 text-center rounded-3xl border border-border shadow-xs">
            <div className="w-12 h-12 bg-primary/10 text-primary rounded-full flex items-center justify-center mx-auto mb-3">
              <Bell className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-foreground">
              {notices.length === 0
                ? "No Announcements Posted"
                : "No Matching Announcements"}
            </h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
              {notices.length === 0
                ? "Post holiday notices, equipment maintenance alerts, or schedule updates for your members."
                : "Try switching status tabs or clearing the search query."}
            </p>
          </div>
        ) : (
          visibleNotices.map((notice) => {
            const isUrgent = notice.priority === "urgent";
            const isImportant = notice.priority === "important";
            const expired = isNoticeExpired(notice.expiresAt);
            const isBusy = busyId === notice.id;

            return (
              <article
                key={notice.id}
                className={`p-5 rounded-3xl border shadow-xs transition-colors ${
                  !notice.isActive || expired
                    ? "opacity-75 bg-muted border-border"
                    : isUrgent
                      ? "border-destructive-border bg-destructive-bg"
                      : isImportant
                        ? "border-warning-border bg-warning-bg"
                        : "border-border bg-card"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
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

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-foreground break-words">
                          {notice.title}
                        </h3>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            isUrgent
                              ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                              : isImportant
                                ? "bg-warning-bg text-warning-foreground border-warning-border"
                                : "bg-muted text-muted-foreground border-border"
                          }`}
                        >
                          {notice.priority}
                        </span>
                        <span className="px-2.5 py-0.5 bg-accent text-accent-foreground border border-border rounded-full text-[10px] font-semibold">
                          {notice.branchName}
                        </span>
                        {!notice.isActive && (
                          <span className="px-2.5 py-0.5 bg-muted text-muted-foreground border border-border rounded-full text-[10px] font-bold">
                            Archived
                          </span>
                        )}
                        {notice.isActive && expired && (
                          <span className="px-2.5 py-0.5 bg-destructive-bg text-destructive-foreground border border-destructive-border rounded-full text-[10px] font-bold">
                            Expired
                          </span>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm text-muted-foreground mt-2 leading-relaxed whitespace-pre-line break-words">
                        {notice.content}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-3">
                        <span>Posted: {formatDate(notice.publishedAt)}</span>
                        {notice.expiresAt && (
                          <span>
                            • {expired ? "Expired" : "Expires"}:{" "}
                            {formatDate(notice.expiresAt)}
                          </span>
                        )}
                        {notice.createdByName && (
                          <span>• By {notice.createdByName}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {canManage && notice.canModify && (
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setEditingNotice({
                            id: notice.id,
                            branchId: notice.branchId,
                            title: notice.title,
                            content: notice.content,
                            priority: notice.priority,
                            expiresAt: notice.expiresAt,
                          })
                        }
                        className="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                        title="Edit Notice"
                        aria-label={`Edit ${notice.title}`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggle(notice)}
                        className="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                        title={
                          notice.isActive
                            ? "Archive Notice"
                            : "Reactivate Notice"
                        }
                        aria-label={
                          notice.isActive
                            ? `Archive ${notice.title}`
                            : `Reactivate ${notice.title}`
                        }
                      >
                        {notice.isActive ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>

                      {confirmDeleteId === notice.id ? (
                        <div className="inline-flex items-center gap-1 ml-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(notice)}
                            className="px-2.5 py-1 rounded-lg bg-destructive text-destructive-foreground text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg border border-border bg-card text-[11px] font-semibold text-foreground cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(notice.id)}
                          className="p-2 text-muted-foreground hover:text-destructive hover:bg-destructive-bg rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                          title="Delete Notice"
                          aria-label={`Delete ${notice.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      <NoticeFormModal
        gymId={gymId}
        branches={branches}
        allowGymWide={allowGymWide}
        mode="edit"
        notice={editingNotice}
        isOpen={Boolean(editingNotice)}
        onClose={() => setEditingNotice(null)}
        onSaved={(msg) => setBanner({ type: "success", text: msg })}
      />
    </div>
  );
}
