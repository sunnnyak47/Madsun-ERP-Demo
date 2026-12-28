/**
 * Environment detection — staging safety.
 *
 * Production is ONLY: Vercel production deployment (VERCEL_ENV=production)
 * or an explicit APP_ENV=production. Everything else (Vercel Preview,
 * local dev, CI, `next start` on a laptop) is treated as staging/test:
 *  - a visible "STAGING / TEST" banner is shown on every page, and
 *  - alert emails are suppressed (logged, never sent) unless
 *    ALLOW_STAGING_EMAIL=true is set explicitly (CI test runs use this
 *    together with the email mock).
 * This makes it impossible for a preview deployment that accidentally
 * shares production env vars to email real recipients or be mistaken
 * for the live system by factory staff.
 */
export type AppEnv = "production" | "staging" | "development";

export function appEnv(): AppEnv {
  const explicit = (process.env.APP_ENV || "").trim().toLowerCase();
  if (explicit === "production" || explicit === "prod") return "production";
  if (explicit === "staging" || explicit === "preview" || explicit === "test")
    return "staging";
  if (explicit === "development" || explicit === "dev") return "development";
  if (process.env.VERCEL_ENV === "production") return "production";
  if (process.env.VERCEL_ENV === "preview") return "staging";
  if (process.env.VERCEL_ENV === "development") return "development";
  return process.env.NODE_ENV === "development" ? "development" : "staging";
}

export const isProduction = () => appEnv() === "production";
export const isStaging = () => !isProduction();

/** Real alert email may leave the building only from production. */
export function emailSuppressed(): boolean {
  if (isProduction()) return false;
  return process.env.ALLOW_STAGING_EMAIL !== "true";
}

export function envInfo() {
  return {
    environment: appEnv(),
    staging: isStaging(),
    vercelEnv: process.env.VERCEL_ENV || null,
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7) || null,
    emailSuppressed: emailSuppressed(),
  };
}
