"use client";

import React, { useActionState } from "react";
import Link from "next/link";
import { Building2, Loader2, Lock, Mail, Phone, User } from "lucide-react";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password-policy";
import { signupOwnerAction } from "@/lib/actions/auth";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import {
  AuthBanner,
  AuthInput,
  AuthPasswordInput,
} from "@/components/auth/auth-primitives";

export default function SignupPage() {
  const [state, formAction, isPending] = useActionState(
    async (_prevState: unknown, formData: FormData) => {
      const result = await signupOwnerAction(formData);
      return result;
    },
    null
  );

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-dumbbells.jpg"
      imageAlt="Gym dumbbells rack"
      anchorText={"Built for modern gyms.\nReady in seconds."}
      anchorSubtext="Manage memberships, renewals, collections, and check-ins in one system."
      backLink={{ href: "/", label: "Website" }}
      title="Create your gym"
      subtitle="Start your 14-day free trial · No credit card required"
    >
      <div className="w-full">
        {state?.error && (
          <AuthBanner tone="danger">{state.error}</AuthBanner>
        )}

        <form action={formAction} className="space-y-3">
          {/* Full Name */}
          <div className="space-y-1">
            <label
              htmlFor="fullName"
              className="block text-[13px] font-medium text-text-secondary"
            >
              Full name
            </label>
            <AuthInput
              id="fullName"
              type="text"
              name="fullName"
              required
              autoComplete="name"
              placeholder="Enter your full name"
              disabled={isPending}
              leftIcon={<User className="h-4 w-4" />}
            />
          </div>

          {/* Gym Name */}
          <div className="space-y-1">
            <label
              htmlFor="gymName"
              className="block text-[13px] font-medium text-text-secondary"
            >
              Gym or business name
            </label>
            <AuthInput
              id="gymName"
              type="text"
              name="gymName"
              required
              autoComplete="organization"
              placeholder="Enter gym name"
              disabled={isPending}
              leftIcon={<Building2 className="h-4 w-4" />}
            />
          </div>

          {/* Phone Number with +91 Indian Prefix */}
          <div className="space-y-1">
            <label
              htmlFor="phone"
              className="block text-[13px] font-medium text-text-secondary"
            >
              Phone number
            </label>
            <div className="flex h-[42px] sm:h-[44px] w-full rounded-[10px] border border-input bg-input-bg text-foreground hover:border-border-strong focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20 transition-colors duration-150 motion-reduce:transition-none overflow-hidden">
              <div className="flex items-center gap-1.5 px-3 bg-card-elevated border-r border-border text-[13px] font-semibold text-text-secondary select-none shrink-0">
                <span className="text-[11px] font-bold text-muted-foreground">
                  IN
                </span>
                <span>+91</span>
              </div>
              <div className="relative flex-1 flex items-center">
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
                  className="h-full w-full bg-transparent pl-9 pr-3.5 text-sm text-foreground placeholder:text-muted-foreground/80 focus:outline-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Email */}
          <div className="space-y-1">
            <label
              htmlFor="email"
              className="block text-[13px] font-medium text-text-secondary"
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
            />
          </div>

          {/* Password */}
          <div className="space-y-1">
            <label
              htmlFor="password"
              className="block text-[13px] font-medium text-text-secondary"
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
            />
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={isPending}
            className="mt-1.5 h-11 w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Setting up workspace...
              </>
            ) : (
              "Create My Gym"
            )}
          </button>
        </form>

        <p className="mt-4 text-center text-[13px] text-muted-foreground">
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
