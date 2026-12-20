"use server";

import { createClient } from "@/lib/supabase/server";
import { resolvePostLoginRedirect, isSafeInternalRedirect } from "@/lib/auth/redirect";
import { getAppBaseUrl } from "@/lib/auth/invitations";
import { newPasswordSchema, resetPasswordSchema } from "@/lib/auth/password-policy";
import {
  LAST_GYM_COOKIE,
  RECOVERY_CONTEXT_COOKIE,
  evaluateRecoverySessionAccess,
  isRecoveryRouteTarget,
} from "@/lib/auth/recovery";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

function isNetworkFailureError(err: unknown): boolean {
  const errObj =
    err && typeof err === "object"
      ? (err as { code?: string; message?: string; name?: string })
      : {};
  const code = (errObj.code || "").toLowerCase();
  const msg = (errObj.message || "").toLowerCase();
  const name = (errObj.name || "").toLowerCase();

  return (
    name.includes("fetcherror") ||
    msg.includes("fetch failed") ||
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network error") ||
    msg.includes("enotfound") ||
    msg.includes("eai_again") ||
    msg.includes("econnrefused") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("timeout") ||
    code === "enotfound" ||
    code === "eai_again" ||
    code === "econnrefused" ||
    code === "econnreset" ||
    code === "etimedout"
  );
}

function logDevAuthError(context: string, err: unknown) {
  if (process.env.NODE_ENV !== "development") {
    return;
  }
  const errObj =
    err && typeof err === "object"
      ? (err as { code?: string; status?: number; name?: string; message?: string })
      : {};
  console.warn(`[auth:${context}]`, {
    name: errObj.name || undefined,
    code: errObj.code || undefined,
    status: typeof errObj.status === "number" ? errObj.status : undefined,
    message: errObj.message ? errObj.message.slice(0, 160) : undefined,
  });
}

const signupSchema = z.object({
  fullName: z.string().min(2, "Full name must be at least 2 characters"),
  gymName: z.string().min(2, "Gym name must be at least 2 characters"),
  email: z.string().trim().email("Valid email required"),
  phone: z.string().min(10, "Phone number must be at least 10 digits"),
  password: newPasswordSchema,
});

export type SignupOwnerActionResult =
  | {
      success: true;
      requiresEmailVerification: true;
      email: string;
    }
  | {
      success: false;
      errorCode?: "validation" | "rate_limited" | "network" | "service" | "provisioning";
      error: string;
    };

export async function signupOwnerAction(
  formData: FormData
): Promise<SignupOwnerActionResult | never> {
  const rawData = {
    fullName: typeof formData.get("fullName") === "string" ? (formData.get("fullName") as string).trim() : "",
    gymName: typeof formData.get("gymName") === "string" ? (formData.get("gymName") as string).trim() : "",
    email: typeof formData.get("email") === "string" ? (formData.get("email") as string).trim() : "",
    phone: typeof formData.get("phone") === "string" ? (formData.get("phone") as string).trim() : "",
    password: typeof formData.get("password") === "string" ? (formData.get("password") as string) : "",
  };

  const validation = signupSchema.safeParse(rawData);
  if (!validation.success) {
    return {
      success: false,
      errorCode: "validation",
      error: validation.error.issues[0]?.message || "Invalid input",
    };
  }

  const { fullName, gymName, email, phone, password } = validation.data;
  const supabase = await createClient();
  const emailRedirectTo = `${getAppBaseUrl()}/auth/callback`;

  if (process.env.NODE_ENV !== "production") {
    console.info("[auth:signup] emailRedirectTo:", emailRedirectTo);
  }

  // One signup attempt. Never probe credentials or bypass email confirmation.
  let data: Awaited<ReturnType<typeof supabase.auth.signUp>>["data"] | null = null;
  let error: Awaited<ReturnType<typeof supabase.auth.signUp>>["error"] = null;
  try {
    const res = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo,
        data: {
          full_name: fullName,
          gym_name: gymName,
          phone,
        },
      },
    });
    data = res.data;
    error = res.error;
  } catch (err) {
    logDevAuthError("signup", err);
    if (isNetworkFailureError(err)) {
      return {
        success: false,
        errorCode: "network",
        error: "Unable to connect right now. Check your internet connection and try again.",
      };
    }
    return {
      success: false,
      errorCode: "service",
      error: "Authentication service is temporarily unavailable. Please try again in a moment.",
    };
  }

  if (error) {
    logDevAuthError("signup", error);
    const code = (error.code || "").toLowerCase();
    if (
      error.status === 429 ||
      code === "over_email_send_rate_limit" ||
      code === "over_request_rate_limit"
    ) {
      return {
        success: false,
        errorCode: "rate_limited",
        error: "Too many attempts. Please try again later.",
      };
    }
    if (isNetworkFailureError(error)) {
      return {
        success: false,
        errorCode: "network",
        error: "Unable to connect right now. Check your internet connection and try again.",
      };
    }
    if (typeof error.status === "number" && error.status >= 500) {
      return {
        success: false,
        errorCode: "service",
        error: "Authentication service is temporarily unavailable. Please try again in a moment.",
      };
    }
    // Non-enumerating pending-verification response for already-registered or ambiguous errors
    return {
      success: true,
      requiresEmailVerification: true,
      email,
    };
  }

  if (!data?.session || !data.user || data.session.user.id !== data.user.id) {
    return {
      success: true,
      requiresEmailVerification: true,
      email,
    };
  }

  const { data: workspace, error: provisionError } = await supabase.rpc("onboard_workspace_v1", {
    p_full_name: fullName,
    p_phone: phone,
    p_gym_name: gymName,
    p_branch_name: "Main Branch",
    p_code: null,
  });
  if (provisionError || !workspace?.gym_id || !workspace.account_id || !workspace.branch_id) {
    logDevAuthError("signup_provision", provisionError);
    return {
      success: false,
      errorCode: "provisioning",
      error: "Unable to confirm gym setup. Sign in to resume onboarding.",
    };
  }
  redirect(`/app/${workspace.gym_id}/dashboard`);
}

const resendEmailSchema = z.string().trim().email("Enter a valid email address.");

export type ResendVerificationActionResult =
  | { success: true; message: string }
  | {
      success: false;
      errorCode: "validation" | "rate_limited" | "network" | "service";
      error: string;
    };

export async function resendVerificationEmailAction(
  email: string
): Promise<ResendVerificationActionResult> {
  const parsed = resendEmailSchema.safeParse(email);
  if (!parsed.success) {
    return {
      success: false,
      errorCode: "validation",
      error: parsed.error.issues[0]?.message || "Enter a valid email address.",
    };
  }

  const supabase = await createClient();
  const emailRedirectTo = `${getAppBaseUrl()}/auth/callback`;

  try {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: parsed.data,
      options: { emailRedirectTo },
    });

    if (error) {
      logDevAuthError("resend_verification", error);
      const code = (error.code || "").toLowerCase();
      const msg = (error.message || "").toLowerCase();
      if (
        error.status === 429 ||
        code === "over_email_send_rate_limit" ||
        code === "over_request_rate_limit" ||
        msg.includes("rate limit") ||
        msg.includes("too many") ||
        msg.includes("security purposes")
      ) {
        return {
          success: false,
          errorCode: "rate_limited",
          error: "Too many requests. Please wait a few minutes and try again.",
        };
      }
      if (isNetworkFailureError(error)) {
        return {
          success: false,
          errorCode: "network",
          error: "Unable to connect right now. Check your internet connection and try again.",
        };
      }
      if (typeof error.status === "number" && error.status >= 500) {
        return {
          success: false,
          errorCode: "service",
          error: "Authentication service is temporarily unavailable. Please try again in a moment.",
        };
      }
    }
  } catch (err) {
    logDevAuthError("resend_verification", err);
    if (isNetworkFailureError(err)) {
      return {
        success: false,
        errorCode: "network",
        error: "Unable to connect right now. Check your internet connection and try again.",
      };
    }
    return {
      success: false,
      errorCode: "service",
      error: "Authentication service is temporarily unavailable. Please try again in a moment.",
    };
  }

  return {
    success: true,
    message:
      "If an unverified account exists for this email, we have sent a verification link.",
  };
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
  | "service"
  | "network"
  | "unexpected";

export interface LoginActionResult {
  success: false;
  errorCode: LoginErrorCode;
  error: string;
}

function mapSignInError(err: unknown): LoginActionResult {
  logDevAuthError("login", err);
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
      error: "Invalid email or password.",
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

  if (typeof errObj.status === "number" && errObj.status >= 500) {
    return {
      success: false,
      errorCode: "service",
      error:
        "Authentication service is temporarily unavailable. Please try again in a moment.",
    };
  }

  if (isNetworkFailureError(err)) {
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
  let destination;
  try {
    destination = await resolvePostLoginRedirect(supabase, cachedUser);

    // Check suspended-only staff before routing to onboarding.
    if (destination.type === "onboarding") {
      const { data: inactiveStaffRows, error } = await supabase
        .from("gym_users")
        .select("id, status")
        .eq("user_id", user.id)
        .neq("status", "active")
        .limit(1);

      if (error || !inactiveStaffRows) throw new Error("Staff check failed");
      if (inactiveStaffRows.length > 0) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        return {
          success: false,
          errorCode: "suspended",
          error:
            "Account access is suspended or unavailable. Contact your gym owner or support.",
        };
      }
    }
  } catch {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return { success: false, errorCode: "network", error: "Unable to verify workspace access. Please try again." };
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

    logDevAuthError("update_password", updateError);

    if (typeof updateError.status === "number" && updateError.status >= 500) {
      return {
        success: false,
        stage: "update",
        error:
          "Authentication service is temporarily unavailable. Please try again in a moment.",
      };
    }

    if (isNetworkFailureError(updateError)) {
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
