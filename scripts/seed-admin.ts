/**
 * scripts/seed-admin.ts
 *
 * Creates the initial admin user from ADMIN_EMAIL / ADMIN_PASSWORD env vars.
 * The user is created with a metadata flag `must_change_password: true` so the
 * app can force a password change on first login.
 *
 * The DB trigger `handle_new_user()` automatically:
 *   1. Inserts a row in `profiles`
 *   2. Grants the `admin` role in `user_roles` for kayoyolandry@gmail.com
 *
 * Usage:
 *   bun run scripts/seed-admin.ts
 *   bun run scripts/migrate.ts --seed   (runs migrations first, then this)
 */
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("❌ Missing ADMIN_EMAIL or ADMIN_PASSWORD in .env");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Check if user already exists
const { data: existing } = await supabase.auth.admin.listUsers();
const alreadyExists = existing?.users?.some(
  (u) => u.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
);

if (alreadyExists) {
  console.log(`ℹ️  Admin user ${ADMIN_EMAIL} already exists, skipping creation.`);
} else {
  const { data, error } = await supabase.auth.admin.createUser({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    email_confirm: true, // auto-confirm email
    user_metadata: {
      must_change_password: true, // force password change on first login
      display_name: "Admin",
    },
  });

  if (error) {
    console.error("❌ Failed to create admin user:", error.message);
    process.exit(1);
  }

  console.log(`✅ Admin user created: ${data.user.email} (id: ${data.user.id})`);
  console.log("   → Role 'admin' auto-assigned by DB trigger handle_new_user()");
  console.log("   → must_change_password: true (force change on first login)");
}
