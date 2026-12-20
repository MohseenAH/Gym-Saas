"use client";

import React, { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Lock, Mail } from "lucide-react";
import { z } from "zod";
import {
  loginAction,
  resendVerificationEmailAction,
  type LoginActionResult,
} from "@/lib/actions/auth";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import {
  AuthBanner,
  AuthInput,
  AuthPasswordInput,
} from "@/components/auth/auth-primitives";

const RESEND_COOLDOWN_SECONDS = 60;

const clientLoginEmailSchema = z
  .string()
  .trim()
  .email("Enter a valid email address.");

function isRedirectErrorLike(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "digest" in err &&
    typeof (err as { digest?: unknown }).digest === "string" &&
    (err as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

function isBrowserNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (!err || typeof err !== "object") {
    return false;
  }
  const msg =
    "message" in err && typeof (err as { message?: unknown }).message === "string"
      ? (err as { message: string }).message.toLowerCase()
      : "";
  const name =
    "name" in err && typeof (err as { name?: unknown }).name === "string"
      ? (err as { name: string }).name.toLowerCase()
      : "";
  return (
    name === "typeerror" &&
    (msg.includes("failed to fetch") ||
      msg.includes("networkerror") ||
      msg.includes("load failed") ||
      msg.includes("network"))
  );
}

interface LoginClientProps {
  redirectParam: string;
  noticeParam: string | null;
  errorParam: string | null;
}

export function LoginClient({
  redirectParam,
  noticeParam,
  errorParam,
}: LoginClientProps) {
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const [isPending, startTransition] = useTransition();
  const [actionResult, setActionResult] = useState<LoginActionResult | null>(
    null
  );
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
  }>({});
  const [lastSubmittedEmail, setLastSubmittedEmail] = useState("");
  const resendLock = useRef(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendFeedback, setResendFeedback] = useState<{
    tone: "success" | "warning" | "danger";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const queryBanner = useMemo(() => {
    if (noticeParam === "password_updated") {
      return {
        tone: "success" as const,
        message: "Password updated. Sign in with your new password.",
      };
    }
    if (noticeParam === "pkce_mismatch") {
      return {
        tone: "warning" as const,
        message:
          "Open verification links in the same browser you requested them from, or sign in with your password.",
      };
    }
    if (noticeParam === "link_expired") {
      return { tone: "warning" as const, message: "This verification link has expired or was already used. Sign in, or request a new link if your email still needs verification." };
    }
    if (noticeParam === "auth_failed" || errorParam) {
      return {
        tone: "danger" as const,
        message:
          "Unable to complete authentication link. Please sign in with your email and password.",
      };
    }
    return null;
  }, [noticeParam, errorParam]);

  const activeBanner = useMemo(() => {
    if (actionResult) {
      const tone =
        actionResult.errorCode === "unverified" ||
        actionResult.errorCode === "rate_limited" ||
        actionResult.errorCode === "network" ||
        actionResult.errorCode === "service"
          ? ("warning" as const)
          : ("danger" as const);
      return { tone, message: actionResult.error };
    }
    return queryBanner;
  }, [actionResult, queryBanner]);

  const handleResendVerification = async () => {
    const targetEmail = (lastSubmittedEmail || emailRef.current?.value || "").trim();
    if (!targetEmail || resendLock.current || resending || resendCooldown > 0) {
      return;
    }
    resendLock.current = true;
    setResending(true);
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    setResendFeedback(null);
    try {
      const res = await resendVerificationEmailAction(targetEmail);
      if (res.success) {
        setResendFeedback({ tone: "success", message: res.message });
      } else {
        setResendFeedback({
          tone: res.errorCode === "rate_limited" ? "warning" : "danger",
          message: res.error,
        });
      }
    } catch (err) {
      setResendFeedback({
        tone: "danger",
        message: isBrowserNetworkError(err)
          ? "Unable to connect right now. Check your internet connection and try again."
          : "Something went wrong. Please refresh the page and try again.",
      });
    } finally {
      resendLock.current = false;
      setResending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current || isPending) {
      return;
    }

    const form = e.currentTarget;
    const formData = new FormData(form);
    const rawEmail =
      typeof formData.get("email") === "string"
        ? (formData.get("email") as string)
        : "";
    const rawPassword =
      typeof formData.get("password") === "string"
        ? (formData.get("password") as string)
        : "";

    const nextFieldErrors: { email?: string; password?: string } = {};
    const emailValidation = clientLoginEmailSchema.safeParse(rawEmail);
    if (!emailValidation.success) {
      nextFieldErrors.email =
        emailValidation.error.issues[0]?.message ||
        "Enter a valid email address.";
    }
    if (rawPassword.length === 0) {
      nextFieldErrors.password = "Enter your password.";
    }

    if (nextFieldErrors.email || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      setActionResult(null);
      setResendFeedback(null);
      if (nextFieldErrors.email) {
        emailRef.current?.focus();
      } else {
        passwordRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setActionResult(null);
    setResendFeedback(null);
    setLastSubmittedEmail(emailValidation.data ?? rawEmail.trim());
    submittingRef.current = true;

    startTransition(async () => {
      try {
        const result = await loginAction(formData);
        if (result && !result.success) {
          setActionResult(result);
        }
      } catch (err) {
        if (isRedirectErrorLike(err)) {
          throw err;
        }
        if (isBrowserNetworkError(err)) {
          setActionResult({
            success: false,
            errorCode: "network",
            error:
              "Unable to connect right now. Check your internet connection and try again.",
          });
        } else {
          setActionResult({
            success: false,
            errorCode: "unexpected",
            error: "Something went wrong. Please refresh the page and try again.",
          });
        }
      } finally {
        submittingRef.current = false;
      }
    });
  };

  const hasCredentialError = actionResult?.errorCode === "invalid";
  const isUnverifiedError = actionResult?.errorCode === "unverified";

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-dumbbells.jpg"
      imageAlt="Gym dumbbells rack lighting"
      anchorText="Run every branch. Zero friction."
      backLink={{ href: "/", label: "Website" }}
    >
      <div>
        <h1 className="text-[25px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
          Welcome back
        </h1>
        <p className="text-sm text-muted-foreground mb-3">
          Sign in to your GymApra account.
        </p>

        <div className="mb-4 flex items-center gap-2 rounded-[10px] border border-info-border bg-info-bg px-3 py-2 text-[12px] leading-snug text-info-foreground">
          <Mail className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
          <span>
            Email-only authentication for now — provide your email address to continue.
          </span>
        </div>

        {activeBanner && (
          <AuthBanner tone={activeBanner.tone}>
            {hasCredentialError ? (
              <span>
                Invalid email or password. New to GymApra?{" "}
                <Link
                  href="/signup"
                  className="font-semibold underline underline-offset-2 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                >
                  Create your gym
                </Link>
              </span>
            ) : isUnverifiedError ? (
              <div className="space-y-2">
                <p>{activeBanner.message}</p>
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={resending || resendCooldown > 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-warning-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-hover disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {resending ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Sending...
                    </>
                  ) : resendCooldown > 0 ? (
                    `Resend verification email (${resendCooldown}s)`
                  ) : (
                    "Resend verification email"
                  )}
                </button>
              </div>
            ) : (
              activeBanner.message
            )}
          </AuthBanner>
        )}

        {resendFeedback && (
          <AuthBanner tone={resendFeedback.tone}>
            {resendFeedback.message}
          </AuthBanner>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {redirectParam && (
            <input type="hidden" name="redirect" value={redirectParam} />
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="login-email"
              className="block text-[13px] font-medium text-text-secondary"
            >
              Email
            </label>
            <AuthInput
              ref={emailRef}
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="owner@yourgym.com"
              disabled={isPending}
              leftIcon={<Mail className="h-4 w-4" />}
              hasError={Boolean(fieldErrors.email || hasCredentialError)}
              aria-describedby={
                fieldErrors.email ? "login-email-error" : undefined
              }
              onChange={() => {
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              required
            />
            {fieldErrors.email && (
              <p
                id="login-email-error"
                role="alert"
                className="text-xs text-destructive-foreground"
              >
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="login-password"
                className="block text-[13px] font-medium text-text-secondary"
              >
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-[13px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                Forgot password?
              </Link>
            </div>
            <AuthPasswordInput
              ref={passwordRef}
              id="login-password"
              name="password"
              autoComplete="current-password"
              placeholder="Enter password"
              disabled={isPending}
              leftIcon={<Lock className="h-4 w-4" />}
              hasError={Boolean(fieldErrors.password || hasCredentialError)}
              aria-describedby={
                fieldErrors.password ? "login-password-error" : undefined
              }
              onChange={() => {
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              required
            />
            {fieldErrors.password && (
              <p
                id="login-password-error"
                role="alert"
                className="text-xs text-destructive-foreground"
              >
                {fieldErrors.password}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="mt-2 h-11 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Signing in...
              </>
            ) : (
              "Log in"
            )}
          </button>
        </form>

        <p className="mt-[22px] text-center text-[13px] text-muted-foreground">
          New to GymApra?{" "}
          <Link
            href="/signup"
            className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            Start free trial
          </Link>
        </p>
      </div>
    </AuthSplitLayout>
  );
}
