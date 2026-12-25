"use client";

import { useState, useMemo, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  MapPin,
  Plus,
  Check,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { createBranchAction, updateBranchAction } from "@/lib/actions/branches";

export interface BranchFormInitialData {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  isActive: boolean;
  isMain?: boolean;
}

interface BranchFormDialogProps {
  gymId: string;
  mode: "create" | "edit";
  isOpen: boolean;
  onClose: () => void;
  initialBranch?: BranchFormInitialData | null;
  titleOverride?: string;
  subtitleOverride?: string;
  onSuccess?: (result: { branchId?: string; mode: "create" | "edit" }) => void;
}

export function BranchFormDialog({
  gymId,
  mode,
  isOpen,
  onClose,
  initialBranch,
  titleOverride,
  subtitleOverride,
  onSuccess,
}: BranchFormDialogProps) {
  const router = useRouter();

  const initialName = mode === "edit" ? initialBranch?.name || "" : "";
  const initialAddress = mode === "edit" ? initialBranch?.address || "" : "";
  const initialCity = mode === "edit" ? initialBranch?.city || "" : "";
  const initialIsActive =
    mode === "edit" ? initialBranch?.isActive ?? true : true;

  const [name, setName] = useState(initialName);
  const [isActive, setIsActive] = useState(initialIsActive);
  const [address, setAddress] = useState(initialAddress);
  const [city, setCity] = useState(initialCity);

  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
  }>({});
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  const isDirty = useMemo(() => {
    return (
      name !== initialName ||
      address !== initialAddress ||
      city !== initialCity ||
      isActive !== initialIsActive
    );
  }, [
    name,
    initialName,
    address,
    initialAddress,
    city,
    initialCity,
    isActive,
    initialIsActive,
  ]);

  function handleRequestClose() {
    if (loading) return;
    if (isDirty && !showUnsavedConfirm) {
      setShowUnsavedConfirm(true);
      return;
    }
    setShowUnsavedConfirm(false);
    onClose();
  }

  function handleConfirmDiscard() {
    setShowUnsavedConfirm(false);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;

    setServerError(null);
    const nextErrors: { name?: string } = {};

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      nextErrors.name = "Branch name must be at least 2 characters.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);

    try {
      if (mode === "create") {
        const res = await createBranchAction({
          gymId,
          name: trimmedName,
          address: address.trim() || undefined,
          city: city.trim() || undefined,
        });

        setLoading(false);
        if (!res.success) {
          setServerError(res.error || "Failed to create branch");
          return;
        }

        setShowUnsavedConfirm(false);
        onClose();
        onSuccess?.({ branchId: res.branchId, mode: "create" });
        startTransition(() => router.refresh());
      } else {
        if (!initialBranch?.id) {
          setLoading(false);
          setServerError("Branch identifier is missing.");
          return;
        }

        const res = await updateBranchAction({
          gymId,
          branchId: initialBranch.id,
          name: trimmedName,
          address: address.trim() || null,
          city: city.trim() || null,
          isActive: initialBranch.isMain ? true : isActive,
        });

        setLoading(false);
        if (!res.success) {
          setServerError(res.error || "Failed to update branch");
          return;
        }

        setShowUnsavedConfirm(false);
        onClose();
        onSuccess?.({ branchId: initialBranch.id, mode: "edit" });
        startTransition(() => router.refresh());
      }
    } catch (err: unknown) {
      setLoading(false);
      setServerError(
        err instanceof Error ? err.message : "An unexpected error occurred"
      );
    }
  }

  const title =
    titleOverride || (mode === "create" ? "Add Branch" : "Edit Branch");
  const subtitle =
    subtitleOverride ||
    (mode === "create"
      ? "Create a new gym branch or location for your business."
      : "Update the details of this gym branch.");

  const formId = `branch-form-${mode}-${initialBranch?.id || "new"}`;
  const trimmedPreviewName = name.trim();
  const trimmedPreviewAddress = address.trim();
  const trimmedPreviewCity = city.trim();
  const isMainBranch = mode === "edit" && Boolean(initialBranch?.isMain);
  const previewIsActive = mode === "create" || isMainBranch || isActive;

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={handleRequestClose}
      title={title}
      subtitle={subtitle}
      icon={
        mode === "create" ? (
          <MapPin className="w-5 h-5" />
        ) : (
          <Building2 className="w-5 h-5" />
        )
      }
      maxWidthClass="md:max-w-[720px]"
      showUnsavedConfirm={showUnsavedConfirm}
      onConfirmDiscard={handleConfirmDiscard}
      onCancelDiscard={() => setShowUnsavedConfirm(false)}
      footer={
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleRequestClose}
            className="min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={loading}
            className="min-h-[44px] md:min-h-0 md:h-10 w-full sm:w-auto px-5 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold shadow-xs inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === "create" ? (
              <Plus className="w-4 h-4" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>{mode === "create" ? "Create Branch" : "Save Changes"}</span>
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {serverError && (
          <div
            role="alert"
            className="p-3 rounded-[11px] bg-destructive-bg border border-destructive-border text-destructive-foreground text-xs sm:text-sm font-medium flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{serverError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(230px,0.85fr)] gap-5 items-start">
          {/* Left Column — Branch Details & Location */}
          <div className="min-w-0 space-y-4">
            {/* Branch Details */}
            <section className="space-y-3">
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor={`${formId}-name`}
                  className="block text-sm font-medium text-foreground"
                >
                  Branch name{" "}
                  <span className="ml-0.5 text-destructive-foreground">*</span>
                </label>
                <div className="relative flex items-center">
                  <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                  <input
                    id={`${formId}-name`}
                    type="text"
                    required
                    minLength={2}
                    placeholder="e.g., Downtown Branch"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          name: undefined,
                        }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.name)}
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                  />
                </div>
                {fieldErrors.name && (
                  <p className="text-xs font-medium text-destructive-foreground">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              {mode === "edit" && (
                <fieldset className="min-w-0 space-y-1.5">
                  <legend className="block text-sm font-medium text-foreground">
                    Status
                  </legend>
                  {initialBranch?.isMain ? (
                    <div
                      id={`${formId}-status`}
                      className="min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] bg-disabled-bg border border-border text-xs sm:text-sm font-semibold text-foreground flex items-center gap-2"
                    >
                      <span className="w-2 h-2 rounded-full bg-success shrink-0" />
                      <span className="truncate">Active (Main Branch)</span>
                    </div>
                  ) : (
                    <div
                      id={`${formId}-status`}
                      className="grid grid-cols-2 gap-1.5"
                      role="group"
                      aria-label="Branch status"
                    >
                      <button
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setIsActive(true)}
                        className={`min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          isActive
                            ? "border-primary bg-accent text-accent-foreground"
                            : "border-border bg-card-elevated text-muted-foreground hover:text-foreground hover:bg-hover"
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isActive ? "bg-success" : "bg-muted-foreground/50"
                          }`}
                        />
                        <span>Active</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={!isActive}
                        onClick={() => setIsActive(false)}
                        className={`min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          !isActive
                            ? "border-primary bg-accent text-accent-foreground"
                            : "border-border bg-card-elevated text-muted-foreground hover:text-foreground hover:bg-hover"
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            !isActive
                              ? "bg-warning"
                              : "bg-muted-foreground/50"
                          }`}
                        />
                        <span>Inactive</span>
                      </button>
                    </div>
                  )}
                </fieldset>
              )}
            </section>

            <hr className="border-divider" />

            {/* Location */}
            <section className="space-y-3">
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor={`${formId}-address`}
                  className="block text-sm font-medium text-foreground"
                >
                  Address
                </label>
                <div className="relative flex items-center">
                  <MapPin className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                  <input
                    id={`${formId}-address`}
                    type="text"
                    placeholder="e.g., 123 Fitness Street, Sector 4"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                  />
                </div>
              </div>

              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor={`${formId}-city`}
                  className="block text-sm font-medium text-foreground"
                >
                  City
                </label>
                <div className="relative flex items-center">
                  <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                  <input
                    id={`${formId}-city`}
                    type="text"
                    placeholder="e.g., Pune"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Right Column — Live Branch Summary / Preview Card */}
          <aside className="min-w-0 rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground inline-flex items-center gap-1.5 min-w-0">
                <Building2 className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">Branch preview</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 inline-flex items-center gap-1.5 ${
                  previewIsActive
                    ? "bg-success-bg border-success-border text-success-foreground"
                    : "bg-muted border-border text-muted-foreground"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    previewIsActive ? "bg-success" : "bg-muted-foreground"
                  }`}
                />
                {isMainBranch
                  ? "Main Branch"
                  : previewIsActive
                  ? "Active"
                  : "Inactive"}
              </span>
            </div>

            <div className="space-y-1.5">
              <div
                className={`text-sm sm:text-base font-semibold leading-snug break-words ${
                  trimmedPreviewName
                    ? "text-foreground"
                    : "text-muted-foreground"
                }`}
              >
                {trimmedPreviewName || "Untitled Branch"}
              </div>

              <div className="flex items-start gap-2 text-xs text-muted-foreground">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  {trimmedPreviewAddress || trimmedPreviewCity ? (
                    <>
                      {trimmedPreviewAddress && (
                        <p className="text-foreground/90 break-words leading-snug">
                          {trimmedPreviewAddress}
                        </p>
                      )}
                      {trimmedPreviewCity && (
                        <p className="text-muted-foreground break-words leading-snug">
                          {trimmedPreviewCity}
                        </p>
                      )}
                    </>
                  ) : (
                    <p>No location added yet</p>
                  )}
                </div>
              </div>
            </div>

            <p className="pt-2.5 border-t border-divider text-xs leading-snug text-muted-foreground">
              {mode === "create"
                ? "New branches start active and can be assigned to staff immediately."
                : isMainBranch
                ? "Primary branch for your workspace. Main branches stay active."
                : "Changes take effect across your workspace once saved."}
            </p>
          </aside>
        </div>
      </form>
    </ResponsiveMemberDialog>
  );
}
