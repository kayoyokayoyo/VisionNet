/**
 * scripts/migrate.ts
 *
 * Auto-migration script: runs all pending Drizzle migrations against the
 * database defined by SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (or
 * LOVABLE_DB_MIGRATION_URL if set).
 *
 * Usage:
 *   bun run scripts/migrate.ts          # run pending migrations
 *   bun run scripts/migrate.ts --seed   # run migrations + seed admin
 *
 * Called automatically by `bun run deploy` (see package.json).
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const dbUrl =
  process.env.LOVABLE_DB_MIGRATION_URL ??
  (() => {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      console.error(
        "❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (or set LOVABLE_DB_MIGRATION_URL)"
      );
      process.exit(1);
    }
    // Build a Postgres connection string from the Supabase project ref.
    // Format: postgresql://postgres.[ref]:[service_role_key]@aws-0-[region].pooler.supabase.com:6543/postgres
    const ref = new URL(url).hostname.split(".")[0]; // e.g. obimebpvqmzqlxtxhwri
    return `postgresql://postgres.${ref}:${key}@aws-0-eu-west-1.pooler.supabase.com:6543/postgres`;
  })();

console.log("🔄 Running migrations...");

const sql = postgres(dbUrl, { max: 1 });
const db = drizzle(sql);

try {
  await migrate(db, { migrationsFolder: "./drizzle/migrations" });
  console.log("✅ Migrations applied successfully.");
} catch (err) {
  console.error("❌ Migration failed:", err);
  process.exit(1);
} finally {
  await sql.end();
}

// If --seed flag is passed, run the admin seed
if (process.argv.includes("--seed")) {
  console.log("🌱 Running admin seed...");
  await import("./seed-admin.js");
}
