"use server";

import { createClient } from "@/lib/supabase/server";
import { resolvePostLoginRedirect, isSafeInternalRedirect } from "@/lib/auth/redirect";
import { resetPasswordSchema } from "@/lib/auth/password-policy";
import {
  LAST_GYM_COOKIE,
  RECOVERY_CONTEXT_COOKIE,
  evaluateRecoverySessionAccess,
  isRecoveryRouteTarget,
} from "@/lib/auth/recovery";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { User } from "@supabase/supabase-js";

const signupSchema = z.object({
  fullName: z.string().min(2, "Full name must be at least 2 characters"),
  gymName: z.string().min(2, "Gym name must be at least 2 characters"),
  email: z.string().email("Valid email required"),
  phone: z.string().min(10, "Phone number must be at least 10 digits"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export async function signupOwnerAction(formData: FormData) {
  const rawData = {
    fullName: formData.get("fullName") as string,
    gymName: formData.get("gymName") as string,
    email: formData.get("email") as string,
    phone: formData.get("phone") as string,
    password: formData.get("password") as string,
  };

  const validation = signupSchema.safeParse(rawData);
  if (!validation.success) {
    return {
      success: false,
      error: validation.error.issues[0]?.message || "Invalid input",
    };
  }

  const { fullName, gymName, email, phone, password } = validation.data;
  const supabase = await createClient();

  // 1. Try signing in first in case account was already created in earlier attempt
  let user: User | null = null;
  const { data: directSignIn } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (directSignIn?.user && directSignIn?.session) {
    user = directSignIn.user;
  } else {
    // 2. Attempt signUp
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          phone: phone,
        },
      },
    });

    if (authError) {
      if (authError.message.includes("rate limit") || authError.message.includes("security purposes")) {
        return {
          success: false,
          error: "Supabase email rate limit reached. Please disable 'Confirm email' in Supabase Dashboard (Authentication > Providers > Email) for instant local development.",
        };
      }
      return { success: false, error: authError.message };
    }

    user = authData?.user;

    // If signUp succeeded but session is null (email confirmation is enabled)
    if (!authData?.session) {
      const { data: retrySignIn, error: retrySignInErr } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (retrySignInErr) {
        if (retrySignInErr.message.toLowerCase().includes("email not confirmed")) {
          return {
            success: false,
            error: "Email confirmation is enabled in your Supabase project. Please either confirm the email sent to your inbox, OR disable 'Confirm email' in Supabase Dashboard (Authentication > Providers > Email) for instant development signup.",
          };
        }
        return { success: false, error: retrySignInErr.message };
      }
      user = retrySignIn?.user;
    }
  }

  if (!user) {
    return { success: false, error: "Authentication required to initialize workspace" };
  }

  // 3. Call Single-Step Provisioning RPC
  const { data: provisionData, error: provisionError } = await supabase.rpc(
    "create_owner_account",
    {
      p_name: fullName,
      p_phone: phone,
      p_gym_name: gymName,
    }
  );

  if (provisionError) {
    if (provisionError.message.includes("Owner account already exists")) {
      const destination = await resolvePostLoginRedirect(supabase, {
        id: user.id,
        email: user.email,
        user_metadata: user.user_metadata,
      });
      redirect(destination.path);
    }
    return {
      success: false,
      error: provisionError.message || "Failed to provision gym workspace",
    };
  }

  const gymId = (provisionData as { gym_id?: string } | null)?.gym_id;
  if (gymId) {
    redirect(`/app/${gymId}/dashboard`);
  }

  redirect("/select-workspace");
}

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

export type LoginErrorCode =
  | "validation"
  | "invalid"
  | "unverified"
  | "suspended"
  | "rate_limited"
  | "network"
  | "unexpected";

export interface LoginActionResult {
  success: false;
  errorCode: LoginErrorCode;
  error: string;
}

function mapSignInError(err: unknown): LoginActionResult {
  const errObj =
    err && typeof err === "object"
      ? (err as { code?: string; message?: string; status?: number })
      : {};
  const code = (errObj.code || "").toLowerCase();
  const msg = (errObj.message || "").toLowerCase();

  if (code === "email_not_confirmed" || msg.includes("email not confirmed")) {
    return {
      success: false,
      errorCode: "unverified",
      error: "Verify your email before logging in.",
    };
  }

  if (
    code === "user_banned" ||
    msg.includes("banned") ||
    msg.includes("suspended") ||
    msg.includes("disabled")
  ) {
    return {
      success: false,
      errorCode: "suspended",
      error:
        "Account access is suspended or unavailable. Contact your gym owner or support.",
    };
  }

  if (
    code === "invalid_credentials" ||
    code === "invalid_grant" ||
    msg.includes("invalid login credentials") ||
    msg.includes("invalid email or password") ||
    msg.includes("invalid grant")
  ) {
    return {
      success: false,
      errorCode: "invalid",
      error: "Incorrect email or password.",
    };
  }

  if (
    errObj.status === 429 ||
    code === "over_request_rate_limit" ||
    msg.includes("rate limit") ||
    msg.includes("too many")
  ) {
    return {
      success: false,
      errorCode: "rate_limited",
      error: "Too many sign-in attempts. Please wait a few minutes and try again.",
    };
  }

  if (
    msg.includes("fetch") ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("econn") ||
    (typeof errObj.status === "number" && errObj.status >= 500)
  ) {
    return {
      success: false,
      errorCode: "network",
      error:
        "Unable to connect right now. Check your internet connection and try again.",
    };
  }

  return {
    success: false,
    errorCode: "unexpected",
    error: "Unable to sign in right now. Please try again.",
  };
}

export async function loginAction(formData: FormData): Promise<LoginActionResult | never> {
  const rawData = {
    email: typeof formData.get("email") === "string" ? (formData.get("email") as string) : "",
    password:
      typeof formData.get("password") === "string"
        ? (formData.get("password") as string)
        : "",
  };

  const validation = loginSchema.safeParse(rawData);
  if (!validation.success) {
    return {
      success: false,
      errorCode: "validation",
      error: validation.error.issues[0]?.message || "Enter your email and password.",
    };
  }

  const { email, password } = validation.data;
  const redirectParam = formData.get("redirect") as string | null;

  let signInResult: Awaited<ReturnType<Awaited<ReturnType<typeof createClient>>["auth"]["signInWithPassword"]>>;
  const supabase = await createClient();

  try {
    signInResult = await supabase.auth.signInWithPassword({
      email,
      password,
    });
  } catch (err) {
    return mapSignInError(err);
  }

  if (signInResult.error || !signInResult.data?.user) {
    return mapSignInError(signInResult.error);
  }

  const user = signInResult.data.user;
  const cachedUser = {
    id: user.id,
    email: user.email,
    user_metadata: user.user_metadata,
  };

  // Clear any prior password-recovery marker on fresh password authentication
  try {
    const cookieStore = await cookies();
    cookieStore.delete(RECOVERY_CONTEXT_COOKIE);
  } catch {
    // Non-fatal
  }

  // Dynamic persona routing
  const destination = await resolvePostLoginRedirect(supabase, cachedUser);

  // If user has 0 active workspaces, check whether they only have suspended/inactive staff access
  if (destination.type === "onboarding") {
    try {
      const { data: inactiveStaffRows } = await supabase
        .from("gym_users")
        .select("id, status")
        .eq("user_id", user.id)
        .neq("status", "active")
        .limit(1);

      if (inactiveStaffRows && inactiveStaffRows.length > 0) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        return {
          success: false,
          errorCode: "suspended",
          error:
            "Account access is suspended or unavailable. Contact your gym owner or support.",
        };
      }
    } catch {
      // Ignore if RLS restricts inactive rows
    }
  }

  // Safe redirect param handling (blocks login/signup/forgot-password/reset-password targets)
  if (
    redirectParam &&
    isSafeInternalRedirect(redirectParam) &&
    redirectParam !== "/login" &&
    redirectParam !== "/signup" &&
    redirectParam !== "/forgot-password" &&
    !isRecoveryRouteTarget(redirectParam)
  ) {
    redirect(redirectParam);
  }

  redirect(destination.path);
}

export type UpdateRecoveredPasswordResult =
  | { success: true; passwordUpdated: true }
  | {
      success: false;
      stage: "validation" | "session" | "update" | "cleanup";
      passwordUpdated?: boolean;
      reason?: "expired" | "pkce_mismatch" | "ordinary_session" | "missing" | "malformed";
      error: string;
    };

export async function updateRecoveredPasswordAction(input: {
  password: string;
  confirmPassword: string;
}): Promise<UpdateRecoveredPasswordResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      stage: "validation",
      error: parsed.error.issues[0]?.message || "Enter a valid password.",
    };
  }

  const supabase = await createClient();
  const cookieStore = await cookies();
  const markerRaw = cookieStore.get(RECOVERY_CONTEXT_COOKIE)?.value ?? null;

  const [userRes, claimsRes] = await Promise.all([
    supabase.auth.getUser(),
    supabase.auth.getClaims(),
  ]);

  const access = evaluateRecoverySessionAccess({
    markerCookieRaw: markerRaw,
    claims: claimsRes.data?.claims ?? null,
    userId: userRes.data?.user?.id ?? null,
  });

  if (access.status !== "valid") {
    try {
      cookieStore.delete(RECOVERY_CONTEXT_COOKIE);
    } catch {
      // Ignore
    }
    return {
      success: false,
      stage: "session",
      reason: access.reason,
      error: "This recovery link is invalid or has expired.",
    };
  }

  let updateError: { code?: string; message?: string; status?: number } | null = null;
  try {
    const res = await supabase.auth.updateUser({
      password: parsed.data.password,
    });
    updateError = res.error;
  } catch (err) {
    updateError =
      err && typeof err === "object"
        ? (err as { code?: string; message?: string; status?: number })
        : { message: "network" };
  }

  if (updateError) {
    const code = (updateError.code || "").toLowerCase();
    const msg = (updateError.message || "").toLowerCase();

    if (code === "same_password" || msg.includes("different from the old password")) {
      return {
        success: false,
        stage: "update",
        error: "Choose a new password that differs from your current password.",
      };
    }

    if (
      code.includes("expired") ||
      msg.includes("expired") ||
      msg.includes("session missing") ||
      msg.includes("not authenticated") ||
      updateError.status === 401 ||
      updateError.status === 403
    ) {
      try {
        cookieStore.delete(RECOVERY_CONTEXT_COOKIE);
      } catch {
        // Ignore
      }
      return {
        success: false,
        stage: "session",
        reason: "expired",
        error: "Your recovery session has expired. Request a new reset link.",
      };
    }

    if (
      updateError.status === 429 ||
      msg.includes("rate limit") ||
      msg.includes("too many")
    ) {
      return {
        success: false,
        stage: "update",
        error: "Too many attempts. Please wait a few minutes and try again.",
      };
    }

    if (msg.includes("fetch") || msg.includes("network") || msg.includes("timeout")) {
      return {
        success: false,
        stage: "update",
        error:
          "Unable to connect right now. Check your internet connection and try again.",
      };
    }

    return {
      success: false,
      stage: "update",
      error: "Unable to update your password right now. Please try again.",
    };
  }

  // Password is now updated. Clean up recovery marker, workspace cookie, and terminate active sessions.
  try {
    cookieStore.delete(RECOVERY_CONTEXT_COOKIE);
    cookieStore.delete(LAST_GYM_COOKIE);
  } catch {
    // Non-fatal
  }

  try {
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "global",
    });
    if (signOutError) {
      return {
        success: false,
        stage: "cleanup",
        passwordUpdated: true,
        error:
          "Your password was updated, but we couldn't finish signing out active sessions. Please retry sign-out before logging in.",
      };
    }
  } catch {
    return {
      success: false,
      stage: "cleanup",
      passwordUpdated: true,
      error:
        "Your password was updated, but we couldn't finish signing out active sessions. Please retry sign-out before logging in.",
    };
  }

  return { success: true, passwordUpdated: true };
}

export async function retryRecoverySignOutAction(): Promise<
  { success: true } | { success: false; error: string }
> {
  const supabase = await createClient();
  const cookieStore = await cookies();

  try {
    cookieStore.delete(RECOVERY_CONTEXT_COOKIE);
    cookieStore.delete(LAST_GYM_COOKIE);
  } catch {
    // Non-fatal
  }

  try {
    const { error } = await supabase.auth.signOut({ scope: "global" });
    if (error) {
      return {
        success: false,
        error:
          "Still unable to finish signing out active sessions. Check your connection and try again.",
      };
    }
    return { success: true };
  } catch {
    return {
      success: false,
      error:
        "Still unable to finish signing out active sessions. Check your connection and try again.",
    };
  }
}

export async function logoutAction() {
  const supabase = await createClient();
  const cookieStore = await cookies();
  try {
    cookieStore.delete(RECOVERY_CONTEXT_COOKIE);
    cookieStore.delete(LAST_GYM_COOKIE);
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Proceed to login even if remote sign-out fails
  }
  redirect("/login");
}
