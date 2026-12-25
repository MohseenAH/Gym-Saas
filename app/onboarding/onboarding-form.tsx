"use client";

import { useActionState } from "react";
import { completeOnboardingAction } from "@/lib/actions/onboarding";
import { Building2, MapPin, User, Phone, ArrowRight, Loader2, Sparkles } from "lucide-react";

interface OnboardingFormProps {
  initialName?: string;
  initialGymName?: string;
  initialPhone?: string;
}

export default function OnboardingForm({
  initialName = "",
  initialGymName = "",
  initialPhone = "",
}: OnboardingFormProps) {
  const [state, formAction, isPending] = useActionState(
    async (_prevState: unknown, formData: FormData) => {
      const result = await completeOnboardingAction(formData);
      return result;
    },
    null
  );

  return (
    <form action={formAction} className="space-y-3">
      {state?.error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-destructive-bg border border-destructive-border text-xs font-medium text-destructive-foreground"
        >
          {state.error}
        </div>
      )}

      {/* Gym Business Name */}
      <div>
        <label className="block text-sm font-medium text-foreground mb-1">
          Gym or business name <span className="ml-0.5 text-destructive-foreground">*</span>
        </label>
        <div className="relative">
          <Building2 className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
          <input
            type="text"
            name="gymName"
            required
            defaultValue={initialGymName}
            placeholder="e.g. Iron Fitness Center"
            className="h-11 w-full pl-10 pr-4 rounded-[10px] border border-input bg-input-bg text-foreground text-base md:text-sm font-normal placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
          />
        </div>
      </div>

      {/* Main Branch Name */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="block text-sm font-medium text-foreground">
            Initial branch name <span className="ml-0.5 text-destructive-foreground">*</span>
          </label>
          <span className="text-xs text-muted-foreground">Default: Main Branch</span>
        </div>
        <div className="relative">
          <MapPin className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
          <input
            type="text"
            name="branchName"
            required
            defaultValue="Main Branch"
            placeholder="e.g. Main Branch, Downtown, or Central"
            className="h-11 w-full pl-10 pr-4 rounded-[10px] border border-input bg-input-bg text-foreground text-base md:text-sm font-normal placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
          />
        </div>
      </div>

      {/* Owner Full Name & Contact Phone */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-foreground mb-1">
            Owner name <span className="ml-0.5 text-destructive-foreground">*</span>
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
            <input
              type="text"
              name="fullName"
              required
              defaultValue={initialName}
              placeholder="e.g. Mohseen Khan"
              className="h-11 w-full pl-10 pr-3 rounded-[10px] border border-input bg-input-bg text-foreground text-base md:text-sm font-normal placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground mb-1">
            Contact phone <span className="ml-0.5 text-destructive-foreground">*</span>
          </label>
          <div className="relative">
            <Phone className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
            <input
              type="tel"
              inputMode="tel"
              name="phone"
              required
              defaultValue={initialPhone}
              placeholder="+91 98765 43210"
              className="h-11 w-full pl-10 pr-3 rounded-[10px] border border-input bg-input-bg text-foreground text-base md:text-sm font-normal placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
            />
          </div>
        </div>
      </div>

      {/* Pilot Code (Optional) */}
      <div>
        <label className="block text-sm font-medium text-foreground mb-1">
          Pilot partner invite code <span className="text-xs font-normal text-muted-foreground">(optional)</span>
        </label>
        <div className="relative">
          <Sparkles className="w-4 h-4 text-primary absolute left-3.5 top-3.5 pointer-events-none" />
          <input
            type="text"
            name="pilotCode"
            placeholder="Optional invitation code"
            className="h-11 w-full pl-10 pr-4 rounded-[10px] border border-input bg-input-bg text-foreground text-base md:text-sm font-normal uppercase font-mono placeholder:font-normal placeholder:normal-case placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
          />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          New accounts start with a 14-day Starter trial.
        </p>
      </div>

      <div className="pt-1">
        <button
          type="submit"
          disabled={isPending}
          className="h-11 w-full flex items-center justify-center gap-2 px-4 rounded-[10px] bg-primary hover:bg-primary-hover active:scale-[0.99] text-primary-foreground text-sm font-semibold shadow-sm transition-all disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
        >
          {isPending ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Setting up your gym...</span>
            </>
          ) : (
            <>
              <span>Complete Setup & Launch Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </form>
  );
}
