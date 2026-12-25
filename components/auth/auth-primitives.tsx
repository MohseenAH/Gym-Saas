"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Info,
} from "lucide-react";
import { evaluatePasswordStrength } from "@/lib/auth/password-policy";

interface AuthBrandMarkProps {
  onPhoto?: boolean;
  size?: "compact" | "default";
  className?: string;
}

export function AuthBrandMark({
  onPhoto = false,
  size = "default",
  className = "",
}: AuthBrandMarkProps) {
  const iconHeightClass = size === "compact" ? "h-6" : "h-[30px]";
  const wordmarkSizeClass =
    size === "compact" ? "text-[19px]" : "text-[22px]";

  return (
    <span
      className={`inline-flex items-center gap-2.5 select-none ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/gymapra-symbol.svg"
        alt=""
        width={520}
        height={430}
        aria-hidden="true"
        className={`${iconHeightClass} w-auto object-contain shrink-0`}
        decoding="async"
      />
      <span
        className={`font-bold italic tracking-[-0.025em] leading-none inline-flex items-baseline ${wordmarkSizeClass}`}
      >
        <span className={onPhoto ? "text-white" : "text-foreground"}>Gym</span>
        <span className="bg-gradient-to-br from-[#FF9100] to-[#FF5500] bg-clip-text text-transparent">
          Apra
        </span>
      </span>
    </span>
  );
}

export type AuthBannerTone = "success" | "warning" | "danger" | "info";

interface AuthBannerProps {
  tone: AuthBannerTone;
  children: React.ReactNode;
  role?: "alert" | "status";
  className?: string;
}

const BANNER_STYLES: Record<
  AuthBannerTone,
  { container: string; icon: string; IconComponent: typeof AlertCircle }
> = {
  success: {
    container: "bg-success-bg border-success-border text-success-foreground",
    icon: "text-success",
    IconComponent: CheckCircle2,
  },
  warning: {
    container: "bg-warning-bg border-warning-border text-warning-foreground",
    icon: "text-warning",
    IconComponent: AlertTriangle,
  },
  danger: {
    container:
      "bg-destructive-bg border-destructive-border text-destructive-foreground",
    icon: "text-destructive",
    IconComponent: AlertCircle,
  },
  info: {
    container: "bg-info-bg border-info-border text-info-foreground",
    icon: "text-info",
    IconComponent: Info,
  },
};

export function AuthBanner({
  tone,
  children,
  role,
  className = "",
}: AuthBannerProps) {
  const { container, icon, IconComponent } = BANNER_STYLES[tone];
  const resolvedRole =
    role ?? (tone === "danger" || tone === "warning" ? "alert" : "status");

  return (
    <div
      role={resolvedRole}
      className={`mb-4 flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-[1.45] font-medium ${container} ${className}`}
    >
      <IconComponent
        className={`h-4 w-4 shrink-0 mt-0.5 ${icon}`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

interface AuthIconBadgeProps {
  tone: "success" | "warning" | "danger" | "info";
  children: React.ReactNode;
  className?: string;
}

const ICON_BADGE_STYLES: Record<AuthIconBadgeProps["tone"], string> = {
  success: "bg-success-bg border-success-border text-success",
  warning: "bg-warning-bg border-warning-border text-warning",
  danger: "bg-destructive-bg border-destructive-border text-destructive",
  info: "bg-info-bg border-info-border text-info",
};

export function AuthIconBadge({
  tone,
  children,
  className = "",
}: AuthIconBadgeProps) {
  return (
    <div
      className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl border ${ICON_BADGE_STYLES[tone]} ${className}`}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

export interface AuthInputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  hasRightAction?: boolean;
  leftIcon?: React.ReactNode;
}

export const AuthInput = React.forwardRef<HTMLInputElement, AuthInputProps>(
  function AuthInput(
    {
      hasError = false,
      hasRightAction = false,
      leftIcon,
      className = "",
      ...props
    },
    ref
  ) {
    const inputEl = (
      <input
        ref={ref}
        aria-invalid={hasError || undefined}
        className={`h-[44px] w-full rounded-[10px] border bg-input-bg text-base sm:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed ${
          leftIcon ? "pl-10" : "px-3.5"
        } ${hasRightAction ? "pr-11" : "pr-3.5"} ${
          hasError
            ? "border-destructive focus-visible:border-destructive focus-visible:ring-3 focus-visible:ring-destructive/20"
            : "border-input hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20"
        } ${className}`}
        {...props}
      />
    );

    if (!leftIcon) {
      return inputEl;
    }

    return (
      <div className="relative flex items-center">
        <span
          className="pointer-events-none absolute left-3.5 flex items-center text-muted-foreground"
          aria-hidden="true"
        >
          {leftIcon}
        </span>
        {inputEl}
      </div>
    );
  }
);

export interface AuthPasswordInputProps
  extends Omit<AuthInputProps, "type" | "hasRightAction"> {
  id: string;
}

export const AuthPasswordInput = React.forwardRef<
  HTMLInputElement,
  AuthPasswordInputProps
>(function AuthPasswordInput(
  { id, leftIcon, className = "", disabled, ...props },
  ref
) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative flex items-center">
      {leftIcon && (
        <span
          className="pointer-events-none absolute left-3.5 z-[1] flex items-center text-muted-foreground"
          aria-hidden="true"
        >
          {leftIcon}
        </span>
      )}
      <AuthInput
        ref={ref}
        id={id}
        type={visible ? "text" : "password"}
        hasRightAction
        disabled={disabled}
        className={`${leftIcon ? "pl-10" : ""} ${className}`}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        disabled={disabled}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        {visible ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
});

interface AuthPasswordStrengthProps {
  password: string;
  showMinLengthError?: boolean;
  id?: string;
}

export function AuthPasswordStrength({
  password,
  showMinLengthError = false,
  id,
}: AuthPasswordStrengthProps) {
  const strength = evaluatePasswordStrength(password);
  const barToneClass =
    strength.score <= 1
      ? "bg-destructive"
      : strength.score === 2
      ? "bg-warning"
      : "bg-success";

  const minLengthClass = strength.hasMinLength
    ? "text-success-foreground"
    : showMinLengthError
    ? "text-destructive-foreground"
    : "text-muted-foreground";

  const optionalClass = (met: boolean) =>
    met ? "text-success-foreground" : "text-muted-foreground";

  return (
    <div id={id} className="mt-1 space-y-1.5" aria-live="polite">
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`h-[3px] rounded-full transition-colors motion-reduce:transition-none ${
              segment <= strength.score ? barToneClass : "bg-border-strong"
            }`}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
        <span className={`inline-flex items-center gap-1 ${minLengthClass}`}>
          {strength.hasMinLength ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Circle className="h-2.5 w-2.5" aria-hidden="true" />
          )}
          8+ chars (required)
        </span>
        <span
          className={`inline-flex items-center gap-1 ${optionalClass(
            strength.hasUppercase
          )}`}
        >
          {strength.hasUppercase ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Circle className="h-2.5 w-2.5" aria-hidden="true" />
          )}
          Uppercase
        </span>
        <span
          className={`inline-flex items-center gap-1 ${optionalClass(
            strength.hasNumber
          )}`}
        >
          {strength.hasNumber ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Circle className="h-2.5 w-2.5" aria-hidden="true" />
          )}
          Number
        </span>
      </div>
    </div>
  );
}
