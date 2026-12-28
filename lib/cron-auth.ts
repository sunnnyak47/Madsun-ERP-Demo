/**
 * Shared Vercel Cron protection (same rule as the daily backup cron):
 * if CRON_SECRET is set, require Authorization: Bearer <secret>;
 * otherwise require Vercel's cron header/user-agent. These endpoints
 * only trigger idempotent jobs and reveal no business data.
 */
export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  const isVercelCron =
    req.headers.get("x-vercel-cron") === "1" ||
    (req.headers.get("user-agent") || "").includes("vercel-cron");
  if (secret) return auth === `Bearer ${secret}`;
  return isVercelCron;
}
