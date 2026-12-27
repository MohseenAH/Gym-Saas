"use client";

import type {
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from "react";
import { forwardRef } from "react";
import { cn } from "@/lib/utils";

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  helperText?: ReactNode;
  error?: string | null;
  rightMeta?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  required = false,
  optional = false,
  hint,
  helperText,
  error,
  rightMeta,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label
          htmlFor={htmlFor}
          className="block text-sm font-medium text-foreground leading-tight"
        >
          {label}
          {required && (
            <span className="ml-0.5 text-destructive-foreground" aria-hidden="true">
              *
            </span>
          )}
          {optional && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              (Optional)
            </span>
          )}
        </label>
        {hint && (
          <span className="text-xs font-normal text-muted-foreground shrink-0">
            {hint}
          </span>
        )}
      </div>

      {children}

      {(error || helperText || rightMeta) && (
        <div className="mt-1 flex items-start justify-between gap-2 text-xs">
          <div className="min-w-0">
            {error ? (
              <p role="alert" className="font-medium text-destructive-foreground">
                {error}
              </p>
            ) : helperText ? (
              <p className="text-muted-foreground">{helperText}</p>
            ) : null}
          </div>
          {rightMeta && (
            <span className="text-muted-foreground tabular-nums shrink-0">
              {rightMeta}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  leftIcon?: ReactNode;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  ({ className, hasError = false, leftIcon, ...props }, ref) => {
    if (leftIcon) {
      return (
        <div className="relative flex items-center">
          <span className="absolute left-3 text-muted-foreground pointer-events-none shrink-0 flex items-center">
            {leftIcon}
          </span>
          <input
            ref={ref}
            aria-invalid={hasError || props["aria-invalid"] || undefined}
            className={cn(
              "w-full h-11 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
              hasError && "border-destructive",
              className
            )}
            {...props}
          />
        </div>
      );
    }

    return (
      <input
        ref={ref}
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
          hasError && "border-destructive",
          className
        )}
        {...props}
      />
    );
  }
);
TextInput.displayName = "TextInput";

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(
  ({ className, hasError = false, rows = 2, ...props }, ref) => (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={hasError || props["aria-invalid"] || undefined}
      className={cn(
        "w-full min-h-[72px] px-3 py-2.5 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors resize-none disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
        hasError && "border-destructive",
        className
      )}
      {...props}
    />
  )
);
TextArea.displayName = "TextArea";
