# Déploiement VisionNet sur Vercel

## 1. Variables d'environnement Vercel

Dans le tableau de bord Vercel (**Settings → Environment Variables**), ajoute les variables listées ci-dessous depuis votre fichier local `.env` :

| Nom de la variable            | Description                                              |
|-------------------------------|----------------------------------------------------------|
| `SUPABASE_URL`                | URL de votre projet Supabase                             |
| `SUPABASE_PUBLISHABLE_KEY`    | Clé publishable/anon Supabase                            |
| `SUPABASE_PROJECT_ID`         | ID de référence du projet Supabase                       |
| `SUPABASE_SERVICE_ROLE_KEY`   | Clé secrète service_role Supabase                        |
| `VITE_SUPABASE_URL`           | Identique à SUPABASE_URL                                 |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Identique à SUPABASE_PUBLISHABLE_KEY                   |
| `VITE_SUPABASE_PROJECT_ID`    | Identique à SUPABASE_PROJECT_ID                          |
| `VN_HASH_PEPPER`              | Secret pour le hachage des clés API (dans votre .env)    |
| `VN_ENCRYPTION_KEY`           | Secret pour le chiffrement AES-GCM (dans votre .env)     |
| `ADMIN_EMAIL`                 | Email admin                                              |
| `ADMIN_PASSWORD`              | Mot de passe temporaire admin                            |

> **Note :** Cochez **Production**, **Preview**, et **Development** pour chaque variable.

## 2. Déroulement du build sur Vercel

La commande `bun run deploy` configurée dans `vercel.json` exécute :
1. **Migrations SQL** (`scripts/migrate.ts`)
2. **Création admin** (`scripts/seed-admin.ts`)
3. **Build Vite** (`vite build`)
