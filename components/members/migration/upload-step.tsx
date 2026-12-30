"use client";

import { useRef } from "react";
import {
  Building2,
  Columns,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import {
  CANONICAL_MIGRATION_HEADERS,
  HEADER_KEY_BY_FIELD,
  type MigrationFieldKey,
} from "@/lib/migration/spreadsheet";

export interface MigrationUploadStepProps {
  isMultiBranch: boolean;
  branches: readonly { id: string; name: string }[];
  selectedBranchId: string;
  onBranchChange: (branchId: string) => void;
  file: File | null;
  detectedFileType: "csv" | "xlsx" | null;
  parsedRowCount: number;
  isDragging: boolean;
  isPreviewing: boolean;
  needsColumnMapping: boolean;
  detectedHeaders: readonly string[];
  columnMapping: Partial<Record<MigrationFieldKey, string>>;
  onColumnMappingChange: (field: MigrationFieldKey, headerName: string) => void;
  onApplyColumnMapping: () => void;
  onDragStateChange: (dragging: boolean) => void;
  onFileSelected: (file: File) => void;
  onClearFile: () => void;
  onDownloadCsvTemplate: () => void;
  onDownloadXlsxTemplate: () => void;
}

const ORDERED_FIELDS = Object.keys(HEADER_KEY_BY_FIELD) as MigrationFieldKey[];

export function MigrationUploadStep({
  isMultiBranch,
  branches,
  selectedBranchId,
  onBranchChange,
  file,
  detectedFileType,
  parsedRowCount,
  isDragging,
  isPreviewing,
  needsColumnMapping,
  detectedHeaders,
  columnMapping,
  onColumnMappingChange,
  onApplyColumnMapping,
  onDragStateChange,
  onFileSelected,
  onClearFile,
  onDownloadCsvTemplate,
  onDownloadXlsxTemplate,
}: MigrationUploadStepProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canApplyMapping =
    Boolean(columnMapping.full_name) && Boolean(columnMapping.phone);

  return (
    <div className="space-y-4">
      {isMultiBranch && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border bg-card-elevated px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Building2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <span>Destination branch</span>
          </div>
          <div className="w-full sm:w-[220px]">
            <select
              aria-label="Destination branch"
              value={selectedBranchId}
              disabled={isPreviewing}
              onChange={(e) => onBranchChange(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer disabled:opacity-60"
            >
              <option value="" disabled className="bg-popover text-popover-foreground">
                Select branch…
              </option>
              {branches.map((b) => (
                <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Clean Dashed Dropzone */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => !isPreviewing && fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !isPreviewing) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          onDragStateChange(true);
        }}
        onDragLeave={() => onDragStateChange(false)}
        onDrop={(e) => {
          e.preventDefault();
          onDragStateChange(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) onFileSelected(dropped);
        }}
        className={`rounded-2xl border-2 border-dashed p-7 sm:p-9 text-center transition-colors cursor-pointer ${
          isDragging
            ? "border-primary bg-primary/5"
            : file && parsedRowCount > 0
              ? "border-success-border bg-success-bg/40"
              : "border-border-strong bg-card-elevated/50 hover:border-primary/60 hover:bg-hover/40"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) onFileSelected(picked);
            e.target.value = "";
          }}
        />

        {isPreviewing ? (
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="w-7 h-7 text-primary animate-spin" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">
              Checking rows &amp; matching plans...
            </p>
          </div>
        ) : file && parsedRowCount > 0 ? (
          <div className="flex flex-col items-center gap-2">
            <span className="w-11 h-11 rounded-xl bg-success-bg border border-success-border text-success-foreground inline-flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 max-w-full">
              <p className="text-sm font-semibold text-foreground truncate">
                {file.name}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                {detectedFileType?.toUpperCase()} · {parsedRowCount} member
                {parsedRowCount === 1 ? "" : "s"} detected
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClearFile();
              }}
              className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-destructive-foreground cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Choose another file</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2.5">
            <span className="w-11 h-11 rounded-xl bg-accent border border-border text-accent-foreground inline-flex items-center justify-center">
              <Upload className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">
                Drop your .xlsx or .csv file here
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                or click to browse · Max 500 rows (up to 2 MB)
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Conditional Column Mapper (shown ONLY when Full Name or Phone wasn't auto-detected) */}
      {needsColumnMapping && detectedHeaders.length > 0 && (
        <div className="rounded-xl border border-warning-border bg-warning-bg/40 p-3.5 space-y-3">
          <div className="flex items-start gap-2">
            <Columns className="w-4 h-4 text-warning-foreground shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground">
                Map your spreadsheet columns
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                We couldn&apos;t auto-detect Full Name or Phone. Match your headers below to continue.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {ORDERED_FIELDS.map((field) => {
              const isRequired = field === "full_name" || field === "phone";
              const label = HEADER_KEY_BY_FIELD[field];
              return (
                <div key={field} className="space-y-1">
                  <label className="text-[11px] font-medium text-foreground">
                    {label}
                    {isRequired && <span className="text-destructive-foreground ml-0.5">*</span>}
                  </label>
                  <select
                    aria-label={`Map column for ${label}`}
                    value={columnMapping[field] || ""}
                    onChange={(e) => onColumnMappingChange(field, e.target.value)}
                    className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    <option value="" disabled={isRequired} className="bg-popover text-popover-foreground">
                      {isRequired ? "Select column…" : "Skip column"}
                    </option>
                    {detectedHeaders.map((h) => (
                      <option key={h} value={h} className="bg-popover text-popover-foreground">
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end pt-1">
            <button
              type="button"
              disabled={!canApplyMapping || isPreviewing}
              onClick={onApplyColumnMapping}
              className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Continue with mapped columns
            </button>
          </div>
        </div>
      )}

      {/* Single Compact Template Utility Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-border/70">
        <span className="text-[11px] text-muted-foreground">
          Simple 7-column template (extra columns also work)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDownloadXlsxTemplate}
            className="min-h-[34px] px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Download Official Template (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={onDownloadCsvTemplate}
            className="min-h-[34px] px-2.5 rounded-lg border border-border bg-card hover:bg-hover text-muted-foreground hover:text-foreground text-xs font-semibold cursor-pointer"
          >
            .csv
          </button>
        </div>
      </div>
    </div>
  );
}
