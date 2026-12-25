"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Lock, ShieldCheck } from "lucide-react";
import {
  retryRecoverySignOutAction,
  updateRecoveredPasswordAction,
} from "@/lib/actions/auth";
import {
  MIN_PASSWORD_LENGTH,
  resetPasswordSchema,
} from "@/lib/auth/password-policy";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import {
  AuthBanner,
  AuthIconBadge,
  AuthPasswordInput,
  AuthPasswordStrength,
} from "@/components/auth/auth-primitives";

export type ResetPasswordInvalidReason =
  | "expired"
  | "pkce_mismatch"
  | "ordinary_session"
  | "missing"
  | "malformed";

interface ResetPasswordClientProps {
  initialStatus: "valid" | "invalid";
  invalidReason?: ResetPasswordInvalidReason;
}

type ResetPhase = "valid" | "updating" | "updated" | "cleanup" | "invalid";

export function ResetPasswordClient({
  initialStatus,
  invalidReason: initialReason = "expired",
}: ResetPasswordClientProps) {
  const router = useRouter();
  const submittingRef = useRef(false);

  const [phase, setPhase] = useState<ResetPhase>(initialStatus);
  const [invalidReason, setInvalidReason] =
    useState<ResetPasswordInvalidReason>(initialReason);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [serverBanner, setServerBanner] = useState<{
    tone: "warning" | "danger";
    message: string;
  } | null>(null);
  const [retryingCleanup, setRetryingCleanup] = useState(false);

  useEffect(() => {
    if (phase !== "updated") {
      return;
    }
    const timer = setTimeout(() => {
      router.replace("/login?notice=password_updated");
      router.refresh();
    }, 600);
    return () => clearTimeout(timer);
  }, [phase, router]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current || phase === "updating") {
      return;
    }

    setServerBanner(null);
    setPasswordError(null);
    setConfirmError(null);

    const parsed = resetPasswordSchema.safeParse({
      password,
      confirmPassword,
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path.includes("confirmPassword")) {
          setConfirmError(issue.message);
        } else {
          setPasswordError(issue.message);
        }
      }
      return;
    }

    submittingRef.current = true;
    setPhase("updating");

    try {
      const result = await updateRecoveredPasswordAction({
        password,
        confirmPassword,
      });

      if (result.success) {
        setPhase("updated");
        return;
      }

      if (result.stage === "session") {
        setInvalidReason(result.reason ?? "expired");
        setPhase("invalid");
        return;
      }

      if (result.stage === "cleanup") {
        setServerBanner({
          tone: "warning",
          message: result.error,
        });
        setPhase("cleanup");
        return;
      }

      if (result.stage === "validation") {
        setPhase("valid");
        if (result.error.toLowerCase().includes("match")) {
          setConfirmError(result.error);
        } else {
          setPasswordError(result.error);
        }
        return;
      }

      setPhase("valid");
      setServerBanner({
        tone: "danger",
        message: result.error,
      });
    } catch {
      setPhase("valid");
      setServerBanner({
        tone: "danger",
        message:
          "Unable to connect right now. Check your internet connection and try again.",
      });
    } finally {
      submittingRef.current = false;
    }
  };

  const handleRetrySignOut = async () => {
    if (retryingCleanup) {
      return;
    }
    setRetryingCleanup(true);
    setServerBanner(null);

    try {
      const result = await retryRecoverySignOutAction();
      if (result.success) {
        setPhase("updated");
      } else {
        setServerBanner({
          tone: "warning",
          message: result.error,
        });
      }
    } catch {
      setServerBanner({
        tone: "warning",
        message:
          "Still unable to finish signing out active sessions. Check your connection and try again.",
      });
    } finally {
      setRetryingCleanup(false);
    }
  };

  const isUpdating = phase === "updating";

  const invalidCopy = (() => {
    if (invalidReason === "ordinary_session") {
      return {
        tone: "warning" as const,
        heading: "Use a recovery link",
        subtext:
          "To protect your account, open a verified password reset link from your email rather than accessing this page from an active session.",
      };
    }
    if (invalidReason === "pkce_mismatch") {
      return {
        tone: "warning" as const,
        heading: "Open link in original browser",
        subtext:
          "This reset link could not be verified in this browser. Open it in the browser where you requested it, or request a fresh link below.",
      };
    }
    return {
      tone: "danger" as const,
      heading: "Link expired",
      subtext: "This recovery link is invalid or has expired.",
    };
  })();

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-kettlebells.jpg"
      imageAlt="Gym kettlebells equipment"
      anchorText="Secure access for every team member."
      backLink={{ href: "/login", label: "Return to login" }}
    >
      <div>
        {phase === "updated" ? (
          <div>
            <AuthIconBadge tone="success">
              <ShieldCheck className="h-[22px] w-[22px]" />
            </AuthIconBadge>
            <h1 className="text-[25px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
              Password updated
            </h1>
            <p className="text-sm text-muted-foreground mb-6">
              Your password has been changed successfully.
            </p>
            <Link
              href="/login?notice=password_updated"
              className="h-11 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              Go to login
            </Link>
          </div>
        ) : phase === "cleanup" ? (
          <div>
            <AuthIconBadge tone="warning">
              <AlertTriangle className="h-[22px] w-[22px]" />
            </AuthIconBadge>
            <h1 className="text-[25px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
              Finish signing out
            </h1>
            <p className="text-sm text-muted-foreground mb-6">
              Your password was updated, but active sessions could not be
              signed out cleanly. Retry sign-out before logging in.
            </p>

            {serverBanner && (
              <AuthBanner tone={serverBanner.tone}>
                {serverBanner.message}
              </AuthBanner>
            )}

            <button
              type="button"
              onClick={handleRetrySignOut}
              disabled={retryingCleanup}
              className="h-11 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              {retryingCleanup ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Signing out...
                </>
              ) : (
                "Retry sign out"
              )}
            </button>
          </div>
        ) : phase === "invalid" ? (
          <div>
            <AuthIconBadge tone={invalidCopy.tone}>
              <AlertTriangle className="h-[22px] w-[22px]" />
            </AuthIconBadge>
            <h1 className="text-[25px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
              {invalidCopy.heading}
            </h1>
            <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
              {invalidCopy.subtext}
            </p>
            <div className="space-y-3">
              <Link
                href="/forgot-password"
                className="h-11 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                Request new link
              </Link>
              <Link
                href="/login"
                className="h-11 w-full rounded-[10px] border border-border bg-card-elevated hover:bg-hover hover:border-border-strong text-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                Return to login
              </Link>
            </div>
          </div>
        ) : (
          <div>
            <h1 className="text-[25px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
              Set new password
            </h1>
            <p className="text-sm text-muted-foreground mb-6">
              Choose a strong password for your account.
            </p>

            {serverBanner && (
              <AuthBanner tone={serverBanner.tone}>
                {serverBanner.message}
              </AuthBanner>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="reset-password"
                  className="block text-sm font-medium text-foreground"
                >
                  New password
                </label>
                <AuthPasswordInput
                  id="reset-password"
                  name="password"
                  autoComplete="new-password"
                  placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                  }}
                  disabled={isUpdating}
                  leftIcon={<Lock className="h-4 w-4" />}
                  hasError={Boolean(passwordError)}
                  aria-describedby={
                    passwordError
                      ? "reset-password-error reset-password-strength"
                      : "reset-password-strength"
                  }
                  required
                />
                <AuthPasswordStrength
                  id="reset-password-strength"
                  password={password}
                  showMinLengthError={Boolean(passwordError)}
                />
                {passwordError && (
                  <p
                    id="reset-password-error"
                    role="alert"
                    className="text-xs font-medium text-destructive-foreground"
                  >
                    {passwordError}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-sm font-medium text-foreground"
                >
                  Confirm password
                </label>
                <AuthPasswordInput
                  id="reset-confirm-password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (confirmError) setConfirmError(null);
                  }}
                  disabled={isUpdating}
                  leftIcon={<Lock className="h-4 w-4" />}
                  hasError={Boolean(confirmError)}
                  aria-describedby={
                    confirmError ? "reset-confirm-error" : undefined
                  }
                  required
                />
                {confirmError && (
                  <p
                    id="reset-confirm-error"
                    role="alert"
                    className="text-xs font-medium text-destructive-foreground"
                  >
                    {confirmError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isUpdating}
                className="mt-2 h-11 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                {isUpdating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Updating...
                  </>
                ) : (
                  "Update password"
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </AuthSplitLayout>
  );
}
