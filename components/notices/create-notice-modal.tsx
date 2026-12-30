"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Bell, Loader2, CheckCircle2 } from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { FormField } from "@/components/ui/form-field";
import {
  createNoticeAction,
  updateNoticeAction,
} from "@/lib/actions/notices";
import {
  createNoticeSchema,
  updateNoticeSchema,
  toNoticeDateInputValue,
} from "@/lib/validations/notices";
import { getTodayIST } from "@/lib/utils";

export interface NoticeBranchOption {
  id: string;
  name: string;
}

export interface EditableNoticeItem {
  id: string;
  branchId: string | null;
  title: string;
  content: string;
  priority: "normal" | "important" | "urgent";
  expiresAt?: string | null;
}

interface NoticeFormModalProps {
  gymId: string;
  branches: NoticeBranchOption[];
  allowGymWide?: boolean;
  isOpen: boolean;
  onClose: () => void;
  mode: "create" | "edit";
  notice?: EditableNoticeItem | null;
  onSaved?: (message: string) => void;
}

function NoticeFormBody({
  gymId,
  branches,
  allowGymWide = true,
  isOpen,
  onClose,
  mode,
  notice,
  onSaved,
}: NoticeFormModalProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const todayIST = getTodayIST();

  const defaultBranchId =
    mode === "edit" && notice
      ? notice.branchId || (allowGymWide ? "" : branches[0]?.id || "")
      : allowGymWide
        ? ""
        : branches[0]?.id || "";

  const [title, setTitle] = useState(
    mode === "edit" && notice ? notice.title : ""
  );
  const [content, setContent] = useState(
    mode === "edit" && notice ? notice.content : ""
  );
  const [priority, setPriority] = useState<"normal" | "important" | "urgent">(
    mode === "edit" && notice ? notice.priority : "normal"
  );
  const [branchId, setBranchId] = useState<string>(defaultBranchId);
  const [expiresAt, setExpiresAt] = useState<string>(
    mode === "edit" && notice ? toNoticeDateInputValue(notice.expiresAt) : ""
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formId = mode === "create" ? "create-notice-form" : "edit-notice-form";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);

    if (!allowGymWide && !branchId) {
      setError("Please select an assigned branch");
      return;
    }

    if (expiresAt.trim() && expiresAt.trim() < todayIST) {
      setError("Expiry date cannot be in the past");
      return;
    }

    if (mode === "create") {
      const parsed = createNoticeSchema.safeParse({
        gymId,
        branchId: branchId || null,
        title: title.trim(),
        content: content.trim(),
        priority,
        expiresAt: expiresAt.trim() || null,
      });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message || "Invalid notice details");
        return;
      }

      setLoading(true);
      try {
        const res = await createNoticeAction(parsed.data);
        if (!res || !res.success) {
          setError(res?.error || "Failed to publish notice");
          setLoading(false);
          return;
        }
        setLoading(false);
        onClose();
        onSaved?.("Notice published successfully.");
        startTransition(() => router.refresh());
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to publish notice");
        setLoading(false);
      }
      return;
    }

    if (!notice) return;
    const parsedUpdate = updateNoticeSchema.safeParse({
      gymId,
      noticeId: notice.id,
      branchId: branchId || null,
      title: title.trim(),
      content: content.trim(),
      priority,
      expiresAt: expiresAt.trim() || null,
    });
    if (!parsedUpdate.success) {
      setError(parsedUpdate.error.issues[0]?.message || "Invalid notice details");
      return;
    }

    setLoading(true);
    try {
      const res = await updateNoticeAction(parsedUpdate.data);
      if (!res || !res.success) {
        setError(res?.error || "Failed to update notice");
        setLoading(false);
        return;
      }
      setLoading(false);
      onClose();
      onSaved?.("Notice updated successfully.");
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update notice");
      setLoading(false);
    }
  }

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={onClose}
      title={mode === "create" ? "New Announcement" : "Edit Announcement"}
      subtitle={
        mode === "create"
          ? "Broadcast operational updates to the member portal"
          : "Update notice text, branch scope, or expiry date"
      }
      icon={<Bell className="w-5 h-5" />}
      maxWidthClass="md:max-w-[520px]"
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={loading}
            className="h-10 inline-flex items-center gap-2 px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {mode === "create" ? "Broadcast Notice" : "Save Changes"}
            </span>
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-xl text-xs font-medium"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor={`${formId}-title`}
            className="block text-sm font-medium text-foreground mb-1.5"
          >
            Announcement title
          </label>
          <input
            id={`${formId}-title`}
            type="text"
            required
            minLength={3}
            maxLength={120}
            placeholder="e.g. Gym Maintenance Hours this Sunday"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full h-11 px-3.5 bg-background border border-input rounded-xl text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus:ring-2 focus:ring-ring"
          />
        </div>

        <div>
          <label
            htmlFor={`${formId}-content`}
            className="block text-sm font-medium text-foreground mb-1.5"
          >
            Message details
          </label>
          <textarea
            id={`${formId}-content`}
            rows={4}
            required
            minLength={5}
            maxLength={2000}
            placeholder="Write message details for members..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full p-3.5 bg-background border border-input rounded-xl text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus:ring-2 focus:ring-ring"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Priority level" htmlFor={`${formId}-priority`}>
            <select
              id={`${formId}-priority`}
              value={priority}
              onChange={(e) =>
                setPriority(e.target.value as "normal" | "important" | "urgent")
              }
              aria-label="Priority level"
              className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              <option value="normal" className="bg-popover text-popover-foreground">Normal (Informational)</option>
              <option value="important" className="bg-popover text-popover-foreground">Important (Highlighted)</option>
              <option value="urgent" className="bg-popover text-popover-foreground">Urgent (High Alert)</option>
            </select>
          </FormField>

          <FormField label="Target branch" htmlFor={`${formId}-branch`}>
            <select
              id={`${formId}-branch`}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              aria-label="Target branch"
              className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              {allowGymWide && (
                <option value="" className="bg-popover text-popover-foreground">
                  All Branches (Gym-Wide)
                </option>
              )}
              {branches.map((b) => (
                <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
                  {b.name}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField
          label="Expiry date"
          htmlFor={`${formId}-expires`}
          hint="IST end of day"
          optional
          helperText="After expiry, members no longer see the announcement on their portal."
        >
          <input
            id={`${formId}-expires`}
            type="date"
            min={todayIST}
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            aria-label="Expiry date"
            className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
          />
        </FormField>
      </form>
    </ResponsiveMemberDialog>
  );
}

export function NoticeFormModal(props: NoticeFormModalProps) {
  if (!props.isOpen) return null;
  const resetKey = `${props.mode}-${props.notice?.id || "new"}-${props.isOpen ? "open" : "closed"}`;
  return <NoticeFormBody key={resetKey} {...props} />;
}

interface CreateNoticeModalProps {
  gymId: string;
  branches: NoticeBranchOption[];
  allowGymWide?: boolean;
  onCreated?: (message: string) => void;
}

export function CreateNoticeModal({
  gymId,
  branches,
  allowGymWide = true,
  onCreated,
}: CreateNoticeModalProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="min-h-10 inline-flex items-center gap-2 px-4 bg-primary hover:bg-primary-hover text-primary-foreground rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer"
      >
        <Plus className="w-4 h-4 shrink-0" />
        <span>Post Announcement</span>
      </button>

      <NoticeFormModal
        gymId={gymId}
        branches={branches}
        allowGymWide={allowGymWide}
        mode="create"
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onSaved={onCreated}
      />
    </>
  );
}
