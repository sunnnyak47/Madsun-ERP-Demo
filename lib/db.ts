import { Pool } from "pg";

/**
 * Shared PostgreSQL pool. DATABASE_URL / POSTGRES_URL are set by the
 * Vercel Neon integration in production; locally set DATABASE_URL in
 * .env.local to use a local Postgres. No secret ever lives in code.
 */
const connectionString =
  process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

export const dbConfigured = () => connectionString.length > 0;

let pool: Pool | null = null;
export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: connectionString.includes("sslmode=disable")
        ? false
        : { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
    });
  }
  return pool;
}
