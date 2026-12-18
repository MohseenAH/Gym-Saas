"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Camera,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from "lucide-react";
import type { StorageImageCategory } from "@/lib/storage/constants";
import {
  removeStorageImage,
  uploadStorageImage,
  validateClientImageFile,
} from "@/lib/storage/client-upload";

interface ImageUploadFieldProps {
  category: StorageImageCategory;
  label: string;
  helperText?: string;
  gymId?: string | null;
  /** Required for immediate upload mode; omit in deferred record-first creation mode */
  entityId?: string | null;
  currentPath?: string | null;
  currentDisplayUrl?: string | null;
  allowRemove?: boolean;
  disabled?: boolean;
  captureMode?: "user" | "environment";
  rounded?: "full" | "lg";
  /** Immediate mode callback when upload/remove completes */
  onCommitted?: (next: { path: string | null; signedUrl: string | null }) => void;
  /** Deferred mode callback when a local file is staged or cleared before record creation */
  onStagedFileChange?: (file: File | null) => void;
}

export function ImageUploadField({
  category,
  label,
  helperText,
  gymId,
  entityId,
  currentPath = null,
  currentDisplayUrl = null,
  allowRemove = true,
  disabled = false,
  captureMode,
  rounded = "lg",
  onCommitted,
  onStagedFileChange,
}: ImageUploadFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const activeDisplay = previewUrl || currentDisplayUrl;
  const isDeferred = !entityId;

  function clearStaged() {
    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }
    setStagedFile(null);
    setPreviewUrl(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
    onStagedFileChange?.(null);
  }

  function handleSelectFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const validationError = validateClientImageFile(file, category);
    if (validationError) {
      setError(validationError);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }

    const objectUrl = URL.createObjectURL(file);
    setStagedFile(file);
    setPreviewUrl(objectUrl);
    setError(null);
    onStagedFileChange?.(file);
  }

  async function handleConfirmUpload(fileToUpload?: File) {
    const file = fileToUpload || stagedFile;
    if (!file || !entityId || busy) return;

    setBusy(true);
    setError(null);

    const res = await uploadStorageImage({
      file,
      category,
      gymId,
      entityId,
      expectedPreviousPath: currentPath ?? null,
    });

    setBusy(false);

    if (!res.success || !res.path) {
      setError(res.error || "Upload failed. Please retry.");
      return;
    }

    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }
    setStagedFile(null);
    setPreviewUrl(null);
    if (inputRef.current) inputRef.current.value = "";
    onCommitted?.({ path: res.path, signedUrl: res.signedUrl ?? null });
  }

  async function handleRemoveCommitted() {
    if (!entityId || !currentPath || busy || !allowRemove) return;

    setBusy(true);
    setError(null);

    const res = await removeStorageImage({
      category,
      gymId,
      entityId,
      expectedPath: currentPath,
    });

    setBusy(false);

    if (!res.success) {
      setError(res.error || "Failed to remove image.");
      return;
    }

    onCommitted?.({ path: null, signedUrl: null });
  }

  const shapeClass = rounded === "full" ? "rounded-full" : "rounded-xl";

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3.5">
        <div
          className={`w-16 h-16 ${shapeClass} border border-border bg-muted flex items-center justify-center overflow-hidden shrink-0`}
        >
          {activeDisplay ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={activeDisplay}
              alt={label}
              className="w-full h-full object-cover"
            />
          ) : (
            <ImageIcon className="w-6 h-6 text-muted-foreground" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-xs font-semibold text-foreground">{label}</div>
          {helperText && (
            <p className="text-[11px] text-muted-foreground leading-snug">
              {helperText}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture={captureMode}
              onChange={handleSelectFile}
              disabled={disabled || busy}
              className="sr-only"
              aria-label={label}
            />

            <label
              htmlFor={inputId}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-foreground text-xs font-semibold transition-colors ${
                disabled || busy
                  ? "opacity-50 cursor-not-allowed"
                  : "cursor-pointer hover:bg-muted"
              }`}
            >
              {captureMode ? (
                <Camera className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Upload className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{activeDisplay ? "Replace" : "Choose Image"}</span>
            </label>

            {!isDeferred && stagedFile && (
              <>
                <button
                  type="button"
                  onClick={() => void handleConfirmUpload()}
                  disabled={busy || disabled}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : error ? (
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{busy ? "Uploading..." : error ? "Retry" : "Save Image"}</span>
                </button>
                <button
                  type="button"
                  onClick={clearStaged}
                  disabled={busy}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              </>
            )}

            {isDeferred && stagedFile && (
              <button
                type="button"
                onClick={clearStaged}
                disabled={busy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}

            {!isDeferred && !stagedFile && currentPath && allowRemove && (
              <button
                type="button"
                onClick={() => void handleRemoveCommitted()}
                disabled={busy || disabled}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50 transition-colors"
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-xs font-medium text-destructive bg-[var(--destructive-bg)] border border-[var(--destructive-border)] rounded-lg px-2.5 py-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
