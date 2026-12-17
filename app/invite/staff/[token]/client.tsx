"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { acceptStaffInvitationAction } from "@/lib/actions/invitations";
import { useRouter } from "next/navigation";
import { Lock, Mail, User, Loader2, ArrowRight } from "lucide-react";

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
            throw new Error(signInError.message);
          }
          activeUser = signInData.user;
        } else {
          // Sign up with new credentials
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

          if (signUpError) {
            if (signUpError.message.toLowerCase().includes("already")) {
              setAuthMode("signin");
              throw new Error(
                "An account with this email already exists. Enter your password to sign in and accept."
              );
            }
            throw new Error(signUpError.message);
          }

          activeUser = signUpData.user;

          // If session was not immediately attached, sign in with password to guarantee session cookies
          if (!signUpData.session) {
            const { data: signInData, error: signInError } =
              await supabase.auth.signInWithPassword({
                email: trimmedEmail,
                password,
              });
            if (signInError) {
              throw new Error(signInError.message);
            }
            activeUser = signInData.user;
          }
        }
      }

      // Upsert profile directly so foreign key to public.profiles is guaranteed
      if (activeUser) {
        const resolvedName =
          trimmedName ||
          (typeof activeUser.user_metadata?.full_name === "string"
            ? activeUser.user_metadata.full_name
            : "") ||
          activeUser.email?.split("@")[0] ||
          "Staff Member";

        const resolvedPhone =
          invitedPhone ||
          (typeof activeUser.user_metadata?.phone === "string"
            ? activeUser.user_metadata.phone
            : null);

        await supabase.from("profiles").upsert({
          id: activeUser.id,
          full_name: resolvedName,
          ...(resolvedPhone ? { phone: resolvedPhone } : {}),
          updated_at: new Date().toISOString(),
        });
      }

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
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200/70 text-sm text-red-700 font-medium">
          {error}
        </div>
      )}

      {isSignedIn ? (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 flex items-center justify-between gap-2">
          <span className="truncate">
            Signed in as{" "}
            <strong className="text-slate-900">{activeSessionEmail}</strong>
          </span>
          <button
            type="button"
            onClick={handleSignOutSwitch}
            className="text-indigo-600 font-semibold hover:underline shrink-0 cursor-pointer"
          >
            Switch account
          </button>
        </div>
      ) : null}

      {(isSignedIn || authMode === "signup") && (
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">
            Your Full Name
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              required={!isSignedIn}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="John Doe"
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>
        </div>
      )}

      {!isSignedIn && (
        <>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@example.com"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">
              {authMode === "signup" ? "Create Password" : "Password"}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>
          </div>
        </>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full mt-2 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Accepting & Joining...
          </>
        ) : (
          <>
            Accept & Enter Workspace <ArrowRight className="w-4 h-4" />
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
            className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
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
