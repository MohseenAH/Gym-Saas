"use client";

import React, { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Lock, Mail } from "lucide-react";
import { z } from "zod";
import { loginAction, type LoginActionResult } from "@/lib/actions/auth";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import {
  AuthBanner,
  AuthInput,
  AuthPasswordInput,
} from "@/components/auth/auth-primitives";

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
        actionResult.errorCode === "network"
          ? ("warning" as const)
          : ("danger" as const);
      return { tone, message: actionResult.error };
    }
    return queryBanner;
  }, [actionResult, queryBanner]);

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
      if (nextFieldErrors.email) {
        emailRef.current?.focus();
      } else {
        passwordRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setActionResult(null);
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
        setActionResult({
          success: false,
          errorCode: "network",
          error:
            "Unable to connect right now. Check your internet connection and try again.",
        });
      } finally {
        submittingRef.current = false;
      }
    });
  };

  const hasCredentialError = actionResult?.errorCode === "invalid";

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
        <p className="text-sm text-muted-foreground mb-6">
          Sign in to your GymApra account.
        </p>

        {activeBanner && (
          <AuthBanner tone={activeBanner.tone}>{activeBanner.message}</AuthBanner>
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
