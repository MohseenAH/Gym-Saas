"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { COMPANY_CONTACT } from "@/lib/config/company";
import {
  CANONICAL_MIGRATION_HEADERS,
  EXAMPLE_MIGRATION_ROWS,
  triggerMigrationDownload,
} from "@/lib/migration/spreadsheet";
import { HelpTopic } from "./shell-context";
import {
  X,
  HelpCircle,
  Layers,
  Users,
  FileSpreadsheet,
  Phone,
  Mail,
  Download,
  ArrowRight,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";

interface HelpSupportModalProps {
  open: boolean;
  onClose: () => void;
  gymId: string;
  initialTopic?: HelpTopic;
  canManageMembers?: boolean;
}

export function HelpSupportModal({
  open,
  onClose,
  gymId,
  initialTopic = "plans",
  canManageMembers = true,
}: HelpSupportModalProps) {
  const [overrideTopic, setOverrideTopic] = useState<Exclude<HelpTopic, null> | null>(
    null
  );
  const activeTopic = overrideTopic ?? (initialTopic || "plans");

  const handleClose = () => {
    setOverrideTopic(null);
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOverrideTopic(null);
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const topics: Array<{
    id: Exclude<HelpTopic, null>;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "plans", label: "Create Plans", icon: Layers },
    { id: "members", label: "Add Members", icon: Users },
    { id: "bulk-import", label: "Quick Migration", icon: FileSpreadsheet },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-support-modal-title"
    >
      <button
        type="button"
        aria-label="Close help dialog backdrop"
        onClick={handleClose}
        className="fixed inset-0 w-full h-full cursor-default"
      />

      <div className="relative z-10 w-full max-w-2xl bg-modal text-card-foreground border border-border rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="help-support-modal-title"
                className="text-base font-bold text-foreground truncate"
              >
                Help &amp; Support
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                Quick setup guides and direct GymApra support
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Help and Support"
            className="w-9 h-9 rounded-xl border border-border bg-muted hover:bg-hover text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
          {/* Guide Topic Tabs */}
          <div className="grid grid-cols-3 gap-2">
            {topics.map((t) => {
              const Icon = t.icon;
              const isSelected = activeTopic === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setOverrideTopic(t.id)}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    isSelected
                      ? "bg-accent border-primary/40 text-accent-foreground"
                      : "bg-muted border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Guide Body */}
          <div className="rounded-2xl border border-border bg-muted p-4 space-y-3">
            {activeTopic === "plans" && (
              <>
                <h3 className="text-sm font-bold text-foreground">
                  How to create membership plans
                </h3>
                <ol className="space-y-1.5 text-xs text-muted-foreground list-decimal list-inside">
                  <li>Open Memberships and switch to the Plans &amp; Offers view.</li>
                  <li>Click Create Plan, set plan name, duration, and price.</li>
                  <li>Save to assign plans immediately during member enrollment.</li>
                </ol>
                {canManageMembers && (
                  <Link
                    href={`/app/${gymId}/memberships`}
                    onClick={handleClose}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline pt-1"
                  >
                    <span>Go to Memberships &amp; Plans</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </>
            )}

            {activeTopic === "members" && (
              <>
                <h3 className="text-sm font-bold text-foreground">
                  How to add members
                </h3>
                <ol className="space-y-1.5 text-xs text-muted-foreground list-decimal list-inside">
                  <li>Open Members and click Quick Member Add (or use Setup Step 2).</li>
                  <li>Enter member full name, 10-digit phone number, and branch.</li>
                  <li>Optionally assign a plan and record initial payment in one step.</li>
                </ol>
                {canManageMembers && (
                  <Link
                    href={`/app/${gymId}/members`}
                    onClick={handleClose}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline pt-1"
                  >
                    <span>Open Members Directory</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </>
            )}

            {activeTopic === "bulk-import" && (
              <>
                <h3 className="text-sm font-bold text-foreground">
                  Quick member migration (CSV &amp; Excel)
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  First create your active membership plans. Then download the CSV or Excel (.xlsx) template with headers{" "}
                  <code className="px-1.5 py-0.5 rounded bg-card border border-border text-foreground">
                    Full Name, Phone, Email, Joining Date, Membership Plan, Start Date, Expiry Date, Amount to Pay, Previously Paid, Pending Dues, Notes
                  </code>{" "}
                  (leave unknown financial balances completely blank). Need help converting Excel sheets or paper registers? Message our onboarding team on WhatsApp below.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      triggerMigrationDownload({
                        format: "xlsx",
                        filenameBase: "gymapra-member-migration-template",
                        headers: [...CANONICAL_MIGRATION_HEADERS],
                        rows: EXAMPLE_MIGRATION_ROWS,
                        sheetName: "Members",
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-card hover:bg-muted border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-primary" />
                    <span>Excel Template (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerMigrationDownload({
                        format: "csv",
                        filenameBase: "gymapra-member-migration-template",
                        headers: [...CANONICAL_MIGRATION_HEADERS],
                        rows: EXAMPLE_MIGRATION_ROWS,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-card hover:bg-muted border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-primary" />
                    <span>CSV Template (.csv)</span>
                  </button>
                  {canManageMembers && (
                    <Link
                      href={`/app/${gymId}/members`}
                      onClick={handleClose}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline px-2"
                    >
                      <span>Open Members Directory</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Direct Support Channels */}
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Direct Support
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <a
                href={COMPANY_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 h-11 px-3 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 transition-opacity"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>WhatsApp Support</span>
              </a>
              <a
                href={COMPANY_CONTACT.callUrl}
                className="flex items-center justify-center gap-2 h-11 px-3 rounded-xl border border-border bg-muted hover:bg-hover text-foreground text-xs font-semibold transition-colors"
              >
                <Phone className="w-4 h-4 text-primary shrink-0" />
                <span>{COMPANY_CONTACT.phone}</span>
              </a>
              <a
                href={COMPANY_CONTACT.emailUrl}
                className="flex items-center justify-center gap-2 h-11 px-3 rounded-xl border border-border bg-muted hover:bg-hover text-foreground text-xs font-semibold transition-colors truncate"
              >
                <Mail className="w-4 h-4 text-primary shrink-0" />
                <span className="truncate">{COMPANY_CONTACT.email}</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
