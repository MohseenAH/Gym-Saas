"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, Mail } from "lucide-react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/client";
import { getRecoveryRedirectUrl } from "@/lib/auth/invitations";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import {
  AuthBanner,
  AuthIconBadge,
  AuthInput,
} from "@/components/auth/auth-primitives";

const forgotEmailSchema = z
  .string()
  .trim()
  .email("Enter a valid email address.");

const RESEND_COOLDOWN_SECONDS = 60;

type BannerState = {
  tone: "warning" | "danger";
  message: string;
} | null;

function mapRecoveryRequestError(err: unknown): {
  tone: "warning" | "danger";
  message: string;
} {
  const obj =
    err && typeof err === "object"
      ? (err as { code?: string; message?: string; status?: number })
      : {};
  const code = (obj.code || "").toLowerCase();
  const msg = (obj.message || "").toLowerCase();

  if (
    obj.status === 429 ||
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    msg.includes("rate limit") ||
    msg.includes("too many") ||
    msg.includes("security purposes")
  ) {
    return {
      tone: "warning",
      message: "Too many requests. Please wait a few minutes.",
    };
  }

  if (
    msg.includes("fetch") ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    (typeof obj.status === "number" && obj.status >= 500)
  ) {
    return {
      tone: "danger",
      message:
        "Unable to connect right now. Check your internet connection and try again.",
    };
  }

  return {
    tone: "danger",
    message: "Unable to send reset link right now. Please try again.",
  };
}

export default function ForgotPasswordPage() {
  const emailRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [banner, setBanner] = useState<BannerState>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const sendRecoveryRequest = async (targetEmail: string) => {
    if (submittingRef.current) {
      return;
    }

    const parsed = forgotEmailSchema.safeParse(targetEmail);
    if (!parsed.success) {
      setFieldError(
        parsed.error.issues[0]?.message || "Enter a valid email address."
      );
      emailRef.current?.focus();
      return;
    }

    setFieldError(null);
    setBanner(null);
    submittingRef.current = true;
    setSending(true);

    try {
      const supabase = createClient();
      const origin =
        typeof window !== "undefined" ? window.location.origin : undefined;
      const redirectTo = getRecoveryRedirectUrl(origin);

      const { error } = await supabase.auth.resetPasswordForEmail(
        parsed.data,
        { redirectTo }
      );

      if (error) {
        setBanner(mapRecoveryRequestError(error));
        return;
      }

      setEmail(parsed.data);
      setSubmitted(true);
      setCooldownSeconds(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setBanner(mapRecoveryRequestError(err));
    } finally {
      submittingRef.current = false;
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await sendRecoveryRequest(email);
  };

  const handleResend = async () => {
    if (cooldownSeconds > 0 || sending) {
      return;
    }
    await sendRecoveryRequest(email);
  };

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-kettlebells.jpg"
      imageAlt="Gym kettlebells equipment"
      anchorText="Secure access for every team member."
      backLink={{ href: "/login", label: "Back to login" }}
    >
      <div>
        {submitted ? (
          <div>
            <AuthIconBadge tone="success">
              <Mail className="h-[22px] w-[22px]" />
            </AuthIconBadge>
            <h1 className="text-[25px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
              Check your email
            </h1>
            <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
              If an account exists for this email address, you will receive a
              password reset link.
            </p>

            {banner && (
              <AuthBanner tone={banner.tone}>{banner.message}</AuthBanner>
            )}

            <div className="space-y-3.5">
              <button
                type="button"
                onClick={handleResend}
                disabled={cooldownSeconds > 0 || sending}
                className="h-11 w-full rounded-[10px] border border-border bg-card-elevated hover:bg-hover hover:border-border-strong text-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                {sending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Sending...
                  </>
                ) : cooldownSeconds > 0 ? (
                  `Resend in ${cooldownSeconds}s`
                ) : (
                  "Resend link"
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubmitted(false);
                  setBanner(null);
                  setFieldError(null);
                }}
                className="w-full text-center text-[13px] font-medium text-primary hover:underline py-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                Use a different email
              </button>
            </div>
          </div>
        ) : (
          <div>
            <h1 className="text-[25px] font-bold tracking-[-0.025em] text-foreground mb-1.5">
              Reset password
            </h1>
            <p className="text-sm text-muted-foreground mb-6">
              Enter your account email to receive a reset link.
            </p>

            {banner && (
              <AuthBanner tone={banner.tone}>{banner.message}</AuthBanner>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="forgot-email"
                  className="block text-[13px] font-medium text-text-secondary"
                >
                  Email
                </label>
                <AuthInput
                  ref={emailRef}
                  id="forgot-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldError) setFieldError(null);
                  }}
                  placeholder="owner@yourgym.com"
                  disabled={sending}
                  leftIcon={<Mail className="h-4 w-4" />}
                  hasError={Boolean(fieldError)}
                  aria-describedby={
                    fieldError ? "forgot-email-error" : undefined
                  }
                  required
                />
                {fieldError && (
                  <p
                    id="forgot-email-error"
                    role="alert"
                    className="text-xs text-destructive-foreground"
                  >
                    {fieldError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={sending}
                className="mt-2 h-11 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                {sending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Sending...
                  </>
                ) : (
                  "Send reset link"
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </AuthSplitLayout>
  );
}
