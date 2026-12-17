import { z } from "zod";

/**
 * Shared GymApra password policy for new password creation.
 * Minimum length is 8 characters without additional mandatory composition rules
 * or silent whitespace trimming.
 *
 * Adoption tracker across authentication entrypoints:
 * - Batch 01 (Implemented now): Reset Password (`app/reset-password`, `lib/actions/auth.ts`)
 * - Batch 02 (Next): Owner Signup (`app/signup/page.tsx`, `signupSchema` in `lib/actions/auth.ts`)
 * - Batch 03 (Planned): Staff Invitation Acceptance (`app/invite/staff/[token]/client.tsx`)
 * - Future Member Portal: Member Account Claim (`app/invite/member/[token]/client.tsx`)
 * Note: Existing user login (`loginSchema`) MUST NOT enforce creation minimum length
 * so shorter legacy accounts remain able to authenticate cleanly.
 */
export const MIN_PASSWORD_LENGTH = 8;

export const newPasswordSchema = z
  .string()
  .min(
    MIN_PASSWORD_LENGTH,
    `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
  );

export const resetPasswordSchema = z
  .object({
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export interface PasswordStrengthFeedback {
  score: 0 | 1 | 2 | 3 | 4;
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
}

/**
 * Evaluates optional advisory password strength signals matching the Reset UI meter.
 * Only `hasMinLength` (`>= 8` exact characters, untrimmed) is required by policy.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthFeedback {
  const hasMinLength = password.length >= MIN_PASSWORD_LENGTH;
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  const rawScore = [hasMinLength, hasUppercase, hasNumber, hasSymbol].filter(Boolean).length;

  return {
    score: Math.min(4, rawScore) as 0 | 1 | 2 | 3 | 4,
    hasMinLength,
    hasUppercase,
    hasNumber,
    hasSymbol,
  };
}
