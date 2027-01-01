/** Why you're on the sign-in screen, when it isn't simply to sign in: `/signin?reason=…`. */
export const SIGN_IN_REASONS = ["expired", "failed", "cancelled", "denied", "signed-out", "ended"] as const;
export type SignInReason = (typeof SIGN_IN_REASONS)[number];
