import { existsSync, readFileSync } from "node:fs";
import postgres from "postgres";

/**
 * Run a posts migration on the live database: 009-posts (default) or 010-post-engagement.
 *
 *   node --experimental-strip-types scripts/migrate-posts.ts [010-post-engagement]   (from apps/web)
 *
 * Additive and `if not exists`: safe to run twice and while the site serves.
 * Prints the row count only; never the connection string.
 */
function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (existsSync(".env.local")) {
    const line = readFileSync(".env.local", "utf8").split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
    const value = line?.slice("DATABASE_URL=".length).trim().replace(/^["']|["']$/g, "");
    if (value) return value;
  }
  throw new Error("DATABASE_URL is not set");
}

const sql = postgres(databaseUrl(), { prepare: false, max: 1 });
await sql.unsafe(readFileSync(`lib/db/migrations/${process.argv[2] ?? "009-posts"}.sql`, "utf8"));
const [row] = await sql`select count(*)::int as n from posts`;
console.log(`posts table ready, ${row.n} rows`);
await sql.end();
