"use client";

import {
  MIN_PASSWORD_LENGTH,
  newPasswordSchema,
} from "@/lib/auth/password-policy";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { acceptStaffInvitationAction } from "@/lib/actions/invitations";
import { useRouter } from "next/navigation";
import { Lock, Mail, User, Loader2, ArrowRight } from "lucide-react";
import {
  AuthBanner,
  AuthInput,
  AuthPasswordInput,
  AuthPasswordStrength,
} from "@/components/auth/auth-primitives";

interface Props {
  token: string;
  gymName: string;
  role: string;
  invitedEmail?: string;
  invitedPhone?: string;
  signedInEmail?: string;
  signedInName?: string;
}

export function StaffAcceptanceClient({
  token,
  gymName,
  role,
  invitedEmail,
  invitedPhone,
  signedInEmail,
  signedInName,
}: Props) {
  void gymName;
  void role;
  const router = useRouter();
  const [activeSessionEmail, setActiveSessionEmail] = useState(
    signedInEmail || ""
  );
  const [authMode, setAuthMode] = useState<"signup" | "signin">("signup");
  const [fullName, setFullName] = useState(signedInName || "");
  const [email, setEmail] = useState(invitedEmail || "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSignedIn = Boolean(activeSessionEmail);

  const handleSignOutSwitch = async () => {
    setError(null);
    const supabase = createClient();
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    setActiveSessionEmail("");
    setAuthMode("signin");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const supabase = createClient();
      const trimmedName = fullName.trim();
      const trimmedEmail = email.trim();

      // Check if user already has a session
      let activeUser = (await supabase.auth.getUser()).data.user;

      if (!activeUser) {
        if (authMode === "signin") {
          const { data: signInData, error: signInError } =
            await supabase.auth.signInWithPassword({
              email: trimmedEmail,
              password,
            });
          if (signInError) {
            throw new Error(
              "Unable to sign in. Check your email confirmation and credentials."
            );
          }
          activeUser = signInData.user;
        } else {
          // Sign up with new credentials
          const check = newPasswordSchema.safeParse(password);
          if (!check.success) throw new Error(check.error.issues[0].message);
          const { data: signUpData, error: signUpError } =
            await supabase.auth.signUp({
              email: trimmedEmail,
              password,
              options: {
                data: {
                  full_name: trimmedName,
                  ...(invitedPhone ? { phone: invitedPhone } : {}),
                },
              },
            });

          if (signUpError || !signUpData.session) {
            setAuthMode("signin");
            throw new Error(
              "Confirm your email if needed, then sign in here with the invited address."
            );
          }
          activeUser = signUpData.session.user;
        }
      }
      if (!activeUser) throw new Error("Sign in with the invited address.");
      // The acceptance RPC matches confirmed identity before provisioning any profile.
      // Accept invitation
      const acceptResult = await acceptStaffInvitationAction(token);
      if (!acceptResult.success) {
        throw new Error(acceptResult.error || "Failed to accept invitation");
      }

      const gymId = (acceptResult as { data?: { gym_id?: string } }).data
        ?.gym_id;
      if (gymId) {
        router.push(`/app/${gymId}/dashboard`);
      } else {
        router.push("/select-workspace");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <AuthBanner tone="danger" className="mb-0">
          {error}
        </AuthBanner>
      )}

      {isSignedIn ? (
        <div className="p-3 rounded-[10px] bg-card-elevated border border-border text-xs text-muted-foreground flex items-center justify-between gap-2">
          <span className="truncate">
            Signed in as{" "}
            <strong className="text-foreground">{activeSessionEmail}</strong>
          </span>
          <button
            type="button"
            onClick={handleSignOutSwitch}
            className="text-foreground font-semibold underline underline-offset-2 hover:opacity-80 shrink-0 cursor-pointer"
          >
            Switch account
          </button>
        </div>
      ) : null}

      {(isSignedIn || authMode === "signup") && (
        <div className="space-y-1.5">
          <label
            htmlFor="invite-full-name"
            className="block text-sm font-medium text-foreground"
          >
            Your full name
          </label>
          <AuthInput
            id="invite-full-name"
            type="text"
            required={!isSignedIn}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="John Doe"
            leftIcon={<User className="w-4 h-4" />}
          />
        </div>
      )}

      {!isSignedIn && (
        <>
          <div className="space-y-1.5">
            <label
              htmlFor="invite-email"
              className="block text-sm font-medium text-foreground"
            >
              Email address
            </label>
            <AuthInput
              id="invite-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@example.com"
              leftIcon={<Mail className="w-4 h-4" />}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="invite-password"
              className="block text-sm font-medium text-foreground"
            >
              {authMode === "signup" ? "Create password" : "Password"}
            </label>
            <AuthPasswordInput
              id="invite-password"
              required
              minLength={authMode === "signup" ? MIN_PASSWORD_LENGTH : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                authMode === "signup"
                  ? `At least ${MIN_PASSWORD_LENGTH} characters`
                  : "Enter your password"
              }
              leftIcon={<Lock className="w-4 h-4" />}
            />
            {authMode === "signup" && (
              <AuthPasswordStrength password={password} />
            )}
          </div>
        </>
      )}

      <button
        type="submit"
        disabled={loading}
        className="h-[44px] w-full mt-1 px-4 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-sm shadow-[var(--shadow-card)] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
            <span>Accepting &amp; Joining...</span>
          </>
        ) : (
          <>
            <span>Accept &amp; Enter Workspace</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </>
        )}
      </button>

      {!isSignedIn && (
        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAuthMode((prev) => (prev === "signup" ? "signin" : "signup"));
            }}
            className="text-xs font-semibold text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer transition-colors"
          >
            {authMode === "signup"
              ? "Already have a GymApra account? Sign in"
              : "Need a new account? Create one"}
          </button>
        </div>
      )}
    </form>
  );
}
