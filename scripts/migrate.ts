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
  process.env.LOVABLE_DB_MIGRATION_URL || process.env.DATABASE_URL;

if (!dbUrl) {
  console.log("ℹ️  Aucune URL PostgreSQL directe (DATABASE_URL ou LOVABLE_DB_MIGRATION_URL) configurée.");
  console.log("   Veuillez exécuter les migrations SQL dans le SQL Editor de Supabase si ce n'est pas déjà fait.");
} else {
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
}

// If --seed flag is passed, run the admin seed
if (process.argv.includes("--seed")) {
  console.log("🌱 Running admin seed...");
  await import("./seed-admin.js");
}
