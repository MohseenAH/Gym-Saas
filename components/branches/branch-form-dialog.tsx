"use client";

import { useState, useMemo, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  MapPin,
  Phone,
  Plus,
  Check,
  Loader2,
  AlertCircle,
  Info,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { createBranchAction, updateBranchAction } from "@/lib/actions/branches";
import { normalizeIndianPhone } from "@/lib/utils";

export interface BranchFormInitialData {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  whatsappPhone?: string | null;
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

function normalizeForComparison(raw?: string | null): string {
  if (!raw || !raw.trim()) return "";
  const res = normalizeIndianPhone(raw);
  if (res.isValid) return res.phone;
  return raw.replace(/\D/g, "");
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
  const initialPhone = mode === "edit" ? initialBranch?.phone || "" : "";
  const initialWhatsappRaw =
    mode === "edit"
      ? initialBranch?.whatsappPhone ?? initialBranch?.phone ?? ""
      : "";
  const initialAddress = mode === "edit" ? initialBranch?.address || "" : "";
  const initialCity = mode === "edit" ? initialBranch?.city || "" : "";
  const initialIsActive =
    mode === "edit" ? initialBranch?.isActive ?? true : true;

  const initialNormalizedPhone = normalizeForComparison(initialPhone);
  const initialNormalizedWa = normalizeForComparison(initialWhatsappRaw);
  const initialSameAsPhone =
    mode === "edit"
      ? Boolean(
          initialNormalizedPhone &&
            initialNormalizedWa &&
            initialNormalizedPhone === initialNormalizedWa
        )
      : false;

  const [name, setName] = useState(initialName);
  const [isActive, setIsActive] = useState(initialIsActive);
  const [phone, setPhone] = useState(initialPhone);
  const [whatsapp, setWhatsapp] = useState(
    initialSameAsPhone ? initialPhone : initialWhatsappRaw
  );
  const [sameAsPhone, setSameAsPhone] = useState(initialSameAsPhone);
  const [address, setAddress] = useState(initialAddress);
  const [city, setCity] = useState(initialCity);

  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    phone?: string;
    whatsapp?: string;
  }>({});
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  const effectiveWhatsapp = sameAsPhone ? phone : whatsapp;

  const isDirty = useMemo(() => {
    return (
      name !== initialName ||
      phone !== initialPhone ||
      effectiveWhatsapp !==
        (initialSameAsPhone ? initialPhone : initialWhatsappRaw) ||
      address !== initialAddress ||
      city !== initialCity ||
      isActive !== initialIsActive
    );
  }, [
    name,
    initialName,
    phone,
    initialPhone,
    effectiveWhatsapp,
    initialSameAsPhone,
    initialWhatsappRaw,
    address,
    initialAddress,
    city,
    initialCity,
    isActive,
    initialIsActive,
  ]);

  const hasIndependentWhatsappDiff = useMemo(() => {
    if (sameAsPhone) return false;
    const normWa = normalizeForComparison(whatsapp);
    const normPh = normalizeForComparison(phone);
    return Boolean(normWa) && normWa !== normPh;
  }, [sameAsPhone, whatsapp, phone]);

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

  function handleSameAsPhoneChange(checked: boolean) {
    setSameAsPhone(checked);
    if (checked) {
      setWhatsapp(phone);
      setFieldErrors((prev) => ({ ...prev, whatsapp: undefined }));
    }
  }

  function handlePhoneChange(val: string) {
    setPhone(val);
    if (sameAsPhone) {
      setWhatsapp(val);
    }
    if (fieldErrors.phone) {
      setFieldErrors((prev) => ({ ...prev, phone: undefined }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;

    setServerError(null);
    const nextErrors: { name?: string; phone?: string; whatsapp?: string } = {};

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      nextErrors.name = "Branch name must be at least 2 characters.";
    }

    let normalizedPhoneToSave: string | null = null;
    if (phone.trim()) {
      const phoneCheck = normalizeIndianPhone(phone.trim());
      if (!phoneCheck.isValid) {
        nextErrors.phone = phoneCheck.error || "Invalid phone number.";
      } else {
        normalizedPhoneToSave = phoneCheck.phone;
      }
    }

    if (!sameAsPhone && whatsapp.trim()) {
      const waCheck = normalizeIndianPhone(whatsapp.trim());
      if (!waCheck.isValid) {
        nextErrors.whatsapp = waCheck.error || "Invalid WhatsApp number.";
      }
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
          phone: normalizedPhoneToSave || undefined,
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
          phone: normalizedPhoneToSave,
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
      maxWidthClass="md:max-w-[600px]"
      showUnsavedConfirm={showUnsavedConfirm}
      onConfirmDiscard={handleConfirmDiscard}
      onCancelDiscard={() => setShowUnsavedConfirm(false)}
      footer={
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleRequestClose}
            className="h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={loading}
            className="h-11 w-full sm:w-auto px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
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
            className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs sm:text-sm font-medium flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{serverError}</span>
          </div>
        )}

        {/* Section A — Branch Details */}
        <section className="space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground leading-tight">
                Branch Details
              </h3>
              <p className="text-xs text-muted-foreground">
                Basic information about this branch.
              </p>
            </div>
          </div>

          <div
            className={
              mode === "edit"
                ? "grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-3"
                : ""
            }
          >
            <div className="min-w-0">
              <label
                htmlFor={`${formId}-name`}
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Branch Name <span className="text-destructive">*</span>
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                      setFieldErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.name)}
                  className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium transition-all"
                />
              </div>
              {fieldErrors.name && (
                <p className="mt-1 text-xs font-medium text-destructive">
                  {fieldErrors.name}
                </p>
              )}
            </div>

            {mode === "edit" && (
              <div className="min-w-0">
                <label
                  htmlFor={`${formId}-status`}
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Status
                </label>
                {initialBranch?.isMain ? (
                  <div
                    id={`${formId}-status`}
                    className="h-11 px-3 bg-muted/50 border border-border rounded-xl text-xs font-semibold text-foreground flex items-center gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span>Active (Main)</span>
                  </div>
                ) : (
                  <select
                    id={`${formId}-status`}
                    value={isActive ? "active" : "inactive"}
                    onChange={(e) => setIsActive(e.target.value === "active")}
                    className="w-full h-11 px-3 bg-background border border-border rounded-xl text-sm font-semibold text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary cursor-pointer"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                )}
              </div>
            )}
          </div>
        </section>

        <hr className="border-border/70" />

        {/* Section B — Contact Information */}
        <section className="space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
              <Phone className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground leading-tight">
                Contact Information
              </h3>
              <p className="text-xs text-muted-foreground">
                How members can reach this branch.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Phone Number */}
            <div className="min-w-0">
              <label
                htmlFor={`${formId}-phone`}
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Phone Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`${formId}-phone`}
                  type="tel"
                  inputMode="tel"
                  placeholder="e.g., +91 98765 43210"
                  value={phone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium transition-all"
                />
              </div>
              {fieldErrors.phone && (
                <p className="mt-1 text-xs font-medium text-destructive">
                  {fieldErrors.phone}
                </p>
              )}
            </div>

            {/* WhatsApp Number with right-aligned "Same as phone" checkbox */}
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor={`${formId}-whatsapp`}
                  className="block text-xs font-semibold text-foreground"
                >
                  WhatsApp Number
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sameAsPhone}
                    onChange={(e) => handleSameAsPhoneChange(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                  />
                  <span>Same as phone</span>
                </label>
              </div>
              <div className="relative">
                <WhatsAppIcon className="w-4 h-4 text-[#25D366] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`${formId}-whatsapp`}
                  type="tel"
                  inputMode="tel"
                  readOnly={sameAsPhone}
                  placeholder="e.g., +91 98765 43210"
                  value={effectiveWhatsapp}
                  onChange={(e) => {
                    setWhatsapp(e.target.value);
                    if (fieldErrors.whatsapp) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        whatsapp: undefined,
                      }));
                    }
                  }}
                  aria-readonly={sameAsPhone}
                  aria-invalid={Boolean(fieldErrors.whatsapp)}
                  className={`w-full h-11 pl-10 pr-3.5 border border-border rounded-xl text-sm placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium transition-all ${
                    sameAsPhone
                      ? "bg-muted/50 text-muted-foreground cursor-not-allowed"
                      : "bg-background text-foreground"
                  }`}
                />
              </div>
              {fieldErrors.whatsapp && (
                <p className="mt-1 text-xs font-medium text-destructive">
                  {fieldErrors.whatsapp}
                </p>
              )}
            </div>
          </div>

          {hasIndependentWhatsappDiff && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Separate WhatsApp number storage is pending a backend schema
                update; currently only the primary Phone Number is saved.
              </span>
            </div>
          )}
        </section>

        <hr className="border-border/70" />

        {/* Section C — Location */}
        <section className="space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground leading-tight">
                Location
              </h3>
              <p className="text-xs text-muted-foreground">
                Branch address and area details.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="min-w-0">
              <label
                htmlFor={`${formId}-address`}
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Address
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`${formId}-address`}
                  type="text"
                  placeholder="e.g., 123 Fitness Street, Sector 4"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium transition-all"
                />
              </div>
            </div>

            <div className="min-w-0">
              <label
                htmlFor={`${formId}-city`}
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                City
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`${formId}-city`}
                  type="text"
                  placeholder="e.g., Pune"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium transition-all"
                />
              </div>
            </div>
          </div>
        </section>
      </form>
    </ResponsiveMemberDialog>
  );
}
