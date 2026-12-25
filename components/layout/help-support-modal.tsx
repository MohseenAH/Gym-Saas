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
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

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
      className="fixed inset-0 z-[80] flex items-end md:items-center justify-center p-0 md:p-5 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-150 motion-reduce:animate-none"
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

      <div className="relative z-10 w-full md:max-w-[640px] max-h-[90dvh] md:max-h-[calc(100dvh-40px)] bg-card text-foreground border-t border-border md:border md:border-border/90 rounded-t-[20px] md:rounded-[14px] shadow-[var(--shadow-popover)] overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 md:slide-in-from-bottom-0 md:zoom-in-[0.98] duration-150 motion-reduce:animate-none">
        {/* Mobile bottom-sheet handle indicator */}
        <div
          aria-hidden="true"
          className="md:hidden w-9 h-1 rounded-full bg-border-strong/70 mx-auto mt-2 mb-0.5 shrink-0"
        />

        {/* Shared compact header */}
        <div className="px-4 py-2.5 md:px-5 md:py-3.5 border-b border-border/80 bg-card shrink-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-[10px] bg-accent text-accent-foreground border border-border/80 flex items-center justify-center shrink-0">
              <HelpCircle className="w-4 h-4 md:w-5 md:h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="help-support-modal-title"
                className="text-base sm:text-lg font-semibold tracking-tight text-foreground truncate"
              >
                Help &amp; Support
              </h2>
              <p className="text-sm font-normal text-muted-foreground truncate mt-0.5">
                Quick setup guides and direct GymApra support
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Help and Support"
            className="min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] md:h-[34px] md:w-[34px] -mr-1.5 md:-mr-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 space-y-4 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent]">
          {/* Guide Topic Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[11px] bg-muted border border-border">
            {topics.map((t) => {
              const Icon = t.icon;
              const isSelected = activeTopic === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setOverrideTopic(t.id)}
                  className={`flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-2 rounded-[8px] border text-xs font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-card border-border text-foreground shadow-xs"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:bg-hover"
                  }`}
                >
                  <Icon className="hidden sm:block w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Guide Body */}
          <div className="rounded-[11px] border border-border bg-card-elevated p-4 space-y-3">
            {activeTopic === "plans" && (
              <>
                <h3 className="text-sm font-semibold text-foreground">
                  How to create membership plans
                </h3>
                <ol className="space-y-1.5 text-xs md:text-sm text-muted-foreground list-decimal list-inside leading-relaxed">
                  <li>Open Memberships and switch to the Plans &amp; Offers view.</li>
                  <li>Click Create Plan, set plan name, duration, and price.</li>
                  <li>Save to assign plans immediately during member enrollment.</li>
                </ol>
                {canManageMembers && (
                  <Link
                    href={`/app/${gymId}/memberships`}
                    onClick={handleClose}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline pt-1"
                  >
                    <span>Go to Memberships &amp; Plans</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </>
            )}

            {activeTopic === "members" && (
              <>
                <h3 className="text-sm font-semibold text-foreground">
                  How to add members
                </h3>
                <ol className="space-y-1.5 text-xs md:text-sm text-muted-foreground list-decimal list-inside leading-relaxed">
                  <li>Open Members and click Quick Member Add (or use Setup Step 2).</li>
                  <li>Enter member full name, 10-digit phone number, and branch.</li>
                  <li>Optionally assign a plan and record initial payment in one step.</li>
                </ol>
                {canManageMembers && (
                  <Link
                    href={`/app/${gymId}/members`}
                    onClick={handleClose}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline pt-1"
                  >
                    <span>Open Members Directory</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </>
            )}

            {activeTopic === "bulk-import" && (
              <>
                <h3 className="text-sm font-semibold text-foreground">
                  Quick member migration (CSV &amp; Excel)
                </h3>
                <p className="text-xs md:text-sm text-muted-foreground leading-relaxed">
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
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 rounded-[10px] bg-card hover:bg-hover border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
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
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 rounded-[10px] bg-card hover:bg-hover border border-border text-xs font-semibold text-foreground transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-primary" />
                    <span>CSV Template (.csv)</span>
                  </button>
                  {canManageMembers && (
                    <Link
                      href={`/app/${gymId}/members`}
                      onClick={handleClose}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline px-2 min-h-[44px] md:min-h-[38px]"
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
            <div className="text-sm font-semibold text-foreground">
              Direct support
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <a
                href={COMPANY_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 h-11 md:h-10 px-3 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold shadow-xs transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>WhatsApp Support</span>
              </a>
              <a
                href={COMPANY_CONTACT.callUrl}
                className="flex items-center justify-center gap-2 h-11 md:h-10 px-3 rounded-[10px] border border-border bg-card hover:bg-hover text-foreground text-xs font-semibold transition-colors"
              >
                <Phone className="w-4 h-4 text-primary shrink-0" />
                <span className="tabular-nums">{COMPANY_CONTACT.phone}</span>
              </a>
              <a
                href={COMPANY_CONTACT.emailUrl}
                className="flex items-center justify-center gap-2 h-11 md:h-10 px-3 rounded-[10px] border border-border bg-card hover:bg-hover text-foreground text-xs font-semibold transition-colors truncate"
              >
                <Mail className="w-4 h-4 text-primary shrink-0" />
                <span className="truncate">{COMPANY_CONTACT.email}</span>
              </a>
            </div>
          </div>
        </div>

        {/* Sticky safe-area tinted footer */}
        <div className="shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 flex items-center justify-end">
          <button
            type="button"
            onClick={handleClose}
            className="w-full sm:w-auto h-11 md:h-10 px-5 rounded-[10px] border border-border bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
