"use client";

import React, { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Building2, Loader2, Lock, Mail, Phone, User } from "lucide-react";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password-policy";
import {
  resendVerificationEmailAction,
  signupOwnerAction,
  type SignupOwnerActionResult,
} from "@/lib/actions/auth";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import {
  AuthBanner,
  AuthIconBadge,
  AuthInput,
  AuthPasswordInput,
} from "@/components/auth/auth-primitives";

const RESEND_COOLDOWN_SECONDS = 60;

export default function SignupPage() {
  const [dismissedVerification, setDismissedVerification] = useState(false);
  const resendLock = useRef(false);
  const [resending, setResending] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [resendFeedback, setResendFeedback] = useState<{
    tone: "success" | "warning" | "danger";
    message: string;
  } | null>(null);

  const [state, formAction, isPending] = useActionState<
    SignupOwnerActionResult | null,
    FormData
  >(async (_prevState, formData) => {
    const result = await signupOwnerAction(formData);
    if (result && result.success && result.requiresEmailVerification) {
      setCooldownSeconds(RESEND_COOLDOWN_SECONDS);
    }
    return result;
  }, null);

  const pendingEmail =
    state && state.success && state.requiresEmailVerification && !dismissedVerification
      ? state.email
      : null;

  useEffect(() => {
    if (cooldownSeconds <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const handleResend = async () => {
    if (!pendingEmail || resendLock.current || resending || cooldownSeconds > 0) {
      return;
    }
    resendLock.current = true;
    setResending(true);
    setCooldownSeconds(RESEND_COOLDOWN_SECONDS);
    setResendFeedback(null);
    try {
      const res = await resendVerificationEmailAction(pendingEmail);
      if (res.success) {
        setResendFeedback({ tone: "success", message: res.message });
      } else {
        setResendFeedback({
          tone: res.errorCode === "rate_limited" ? "warning" : "danger",
          message: res.error,
        });
      }
    } catch {
      setResendFeedback({
        tone: "danger",
        message: "Something went wrong. Please refresh the page and try again.",
      });
    } finally {
      resendLock.current = false;
      setResending(false);
    }
  };

  if (pendingEmail) {
    return (
      <AuthSplitLayout
        imageSrc="/images/auth-gym-dumbbells.jpg"
        imageAlt="Gym dumbbells rack"
        anchorText={"Built for modern gyms.\nReady in seconds."}
        anchorSubtext="Manage memberships, renewals, collections, and check-ins in one system."
        backLink={{ href: "/login", label: "Back to login" }}
        compact
      >
        <div>
          <AuthIconBadge tone="success">
            <Mail className="h-[22px] w-[22px]" />
          </AuthIconBadge>
          <h1 className="text-[24px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
            Check your email
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed mb-4">
            If verification is needed, check the inbox and spam folder for{" "}
            <span className="font-semibold text-foreground break-all">{pendingEmail}</span>.
            Use the newest link to continue.
          </p>
          <p className="text-sm mb-4">
            Already verified? <Link className="text-primary font-semibold underline" href="/login">Sign in</Link>
          </p>

          {resendFeedback && (
            <AuthBanner tone={resendFeedback.tone}>
              {resendFeedback.message}
            </AuthBanner>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleResend}
              disabled={cooldownSeconds > 0 || resending}
              className="h-11 w-full rounded-[10px] border border-border bg-card-elevated hover:bg-hover hover:border-border-strong text-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              {resending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Sending...
                </>
              ) : cooldownSeconds > 0 ? (
                `Resend verification email (${cooldownSeconds}s)`
              ) : (
                "Resend verification email"
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setDismissedVerification(true);
                setResendFeedback(null);
              }}
              className="w-full text-center text-[13px] font-medium text-primary hover:underline py-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
            >
              Use a different email
            </button>
          </div>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-dumbbells.jpg"
      imageAlt="Gym dumbbells rack"
      anchorText={"Built for modern gyms.\nReady in seconds."}
      anchorSubtext="Manage memberships, renewals, collections, and check-ins in one system."
      backLink={{ href: "/", label: "Website" }}
      title="Create your gym"
      subtitle="Start your 14-day free trial · No credit card required"
      compact
    >
      <div className="w-full">
        <div className="mb-3 flex items-center gap-2 rounded-[10px] border border-info-border bg-info-bg px-3 py-2 text-[12px] leading-snug text-info-foreground">
          <Mail className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
          <span>
            Email-only authentication for now — provide your email address to continue.
          </span>
        </div>

        {state && !state.success && state.error && (
          <AuthBanner
            tone={
              state.errorCode === "rate_limited" ||
              state.errorCode === "service" ||
              state.errorCode === "network"
                ? "warning"
                : "danger"
            }
          >
            {state.error}
          </AuthBanner>
        )}

        <form
          action={(fd) => {
            setDismissedVerification(false);
            setResendFeedback(null);
            formAction(fd);
          }}
          className="space-y-3"
        >
          {/* Full Name & Gym Name side-by-side on desktop/tablet */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="fullName"
                className="block text-[12.5px] font-medium text-text-secondary"
              >
                Full name
              </label>
              <AuthInput
                id="fullName"
                type="text"
                name="fullName"
                required
                autoComplete="name"
                placeholder="Your full name"
                disabled={isPending}
                leftIcon={<User className="h-4 w-4" />}
                className="h-11 sm:h-10"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="gymName"
                className="block text-[12.5px] font-medium text-text-secondary"
              >
                Gym or business name
              </label>
              <AuthInput
                id="gymName"
                type="text"
                name="gymName"
                required
                autoComplete="organization"
                placeholder="Your gym name"
                disabled={isPending}
                leftIcon={<Building2 className="h-4 w-4" />}
                className="h-11 sm:h-10"
              />
            </div>
          </div>

          {/* Phone Number with +91 Indian Prefix */}
          <div className="space-y-1">
            <label
              htmlFor="phone"
              className="block text-[12.5px] font-medium text-text-secondary"
            >
              Phone number
            </label>
            <div className="flex h-11 sm:h-10 w-full rounded-[10px] border border-input bg-input-bg text-foreground hover:border-border-strong focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20 transition-colors duration-150 motion-reduce:transition-none overflow-hidden">
              <div className="flex items-center gap-1.5 px-3 bg-card-elevated border-r border-border text-[13px] font-semibold text-text-secondary select-none shrink-0">
                <span className="text-[11px] font-bold text-muted-foreground">
                  IN
                </span>
                <span>+91</span>
              </div>
              <div className="relative flex-1 flex items-center min-w-0">
                <Phone
                  className="h-4 w-4 text-muted-foreground pointer-events-none absolute left-3"
                  aria-hidden="true"
                />
                <input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  name="phone"
                  required
                  autoComplete="tel"
                  placeholder="98765 43210"
                  disabled={isPending}
                  className="h-full w-full bg-transparent pl-9 pr-3.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/80 focus:outline-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Email */}
          <div className="space-y-1">
            <label
              htmlFor="email"
              className="block text-[12.5px] font-medium text-text-secondary"
            >
              Email address
            </label>
            <AuthInput
              id="email"
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="owner@yourgym.com"
              disabled={isPending}
              leftIcon={<Mail className="h-4 w-4" />}
              className="h-11 sm:h-10"
            />
          </div>

          {/* Password */}
          <div className="space-y-1">
            <label
              htmlFor="password"
              className="block text-[12.5px] font-medium text-text-secondary"
            >
              Password
            </label>
            <AuthPasswordInput
              id="password"
              name="password"
              required
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
              disabled={isPending}
              leftIcon={<Lock className="h-4 w-4" />}
              className="h-11 sm:h-10"
            />
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={isPending}
            className="mt-1 h-11 sm:h-10 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Setting up your gym...
              </>
            ) : (
              "Create My Gym"
            )}
          </button>
        </form>

        <p className="mt-3 text-center text-[13px] text-muted-foreground">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            Log in
          </Link>
        </p>
      </div>
    </AuthSplitLayout>
  );
}
