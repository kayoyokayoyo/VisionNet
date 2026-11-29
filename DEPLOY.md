# Déploiement VisionNet sur Vercel

## Prérequis

- Un compte [Vercel](https://vercel.com)
- Un repo GitHub connecté à Vercel
- Les secrets Supabase + crypto

## 1. Variables d'environnement Vercel

Dans **Vercel Dashboard → Settings → Environment Variables**, ajoute ces secrets :

| Nom du secret Vercel          | Valeur                                |
|-------------------------------|---------------------------------------|
| `supabase_url`                | URL Supabase (ex: `https://xxx.supabase.co`) |
| `supabase_publishable_key`    | Clé `anon` / `publishable` Supabase   |
| `supabase_project_id`         | Reference ID du projet Supabase       |
| `supabase_service_role_key`   | Clé `service_role` Supabase           |
| `vn_hash_pepper`              | Secret pour le hachage des clés API   |
| `vn_encryption_key`           | Secret pour le chiffrement AES-GCM    |
| `admin_email`                 | Email de l'admin initial              |
| `admin_password`              | Mot de passe initial de l'admin       |

> **Note** : Les noms en minuscules sont des **Vercel Secrets** référencés par `@nom` dans `vercel.json`.

## 2. Ce qui se passe au déploiement

La commande `bun run deploy` exécute automatiquement :

1. **Migrations** : `scripts/migrate.ts` applique les fichiers SQL de `drizzle/migrations/`
2. **Seed admin** : `scripts/seed-admin.ts` crée l'utilisateur admin (si inexistant)
3. **Build** : `vite build` compile l'app pour la production

## 3. Commandes utiles

```sh
# Dev local
bun run dev

# Build seul
bun run build

# Migrations seules
bun run migrate

# Seed admin seul
bun run seed

# Tout-en-un (ce que Vercel exécute)
bun run deploy

# Tests
bun run test
```

## 4. Première connexion

L'admin se connecte avec `ADMIN_EMAIL` / `ADMIN_PASSWORD`, puis est redirigé
vers la page de changement de mot de passe obligatoire.
