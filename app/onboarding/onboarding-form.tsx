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
          className="p-3 rounded-xl bg-destructive-bg border border-destructive-border text-xs font-semibold text-destructive-foreground"
        >
          {state.error}
        </div>
      )}

      {/* Gym Business Name */}
      <div>
        <label className="block text-[12px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
          Gym / Business Name <span className="text-destructive">*</span>
        </label>
        <div className="relative">
          <Building2 className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
          <input
            type="text"
            name="gymName"
            required
            defaultValue={initialGymName}
            placeholder="e.g. Iron Fitness Center"
            className="h-11 w-full pl-10 pr-4 rounded-[10px] border border-input bg-input-bg text-foreground text-base sm:text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
          />
        </div>
      </div>

      {/* Main Branch Name */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="block text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
            Initial Branch Name <span className="text-destructive">*</span>
          </label>
          <span className="text-[11px] text-muted-foreground/80">Default: Main Branch</span>
        </div>
        <div className="relative">
          <MapPin className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
          <input
            type="text"
            name="branchName"
            required
            defaultValue="Main Branch"
            placeholder="e.g. Main Branch, Downtown, or Central"
            className="h-11 w-full pl-10 pr-4 rounded-[10px] border border-input bg-input-bg text-foreground text-base sm:text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
          />
        </div>
      </div>

      {/* Owner Full Name & Contact Phone */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[12px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            Owner Name <span className="text-destructive">*</span>
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
            <input
              type="text"
              name="fullName"
              required
              defaultValue={initialName}
              placeholder="e.g. Mohseen Khan"
              className="h-11 w-full pl-10 pr-3 rounded-[10px] border border-input bg-input-bg text-foreground text-base sm:text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
            />
          </div>
        </div>

        <div>
          <label className="block text-[12px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            Contact Phone <span className="text-destructive">*</span>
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
              className="h-11 w-full pl-10 pr-3 rounded-[10px] border border-input bg-input-bg text-foreground text-base sm:text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
            />
          </div>
        </div>
      </div>

      {/* Pilot Code (Optional) */}
      <div>
        <label className="block text-[12px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
          Pilot Partner Invite Code <span className="text-muted-foreground/70 font-normal lowercase">(optional)</span>
        </label>
        <div className="relative">
          <Sparkles className="w-4 h-4 text-primary absolute left-3.5 top-3.5 pointer-events-none" />
          <input
            type="text"
            name="pilotCode"
            placeholder="Optional invitation code"
            className="h-11 w-full pl-10 pr-4 rounded-[10px] border border-input bg-input-bg text-foreground text-base sm:text-sm uppercase font-mono focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring transition-all"
          />
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">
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
