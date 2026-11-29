<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->
## Project rules
- Backend is Lovable Cloud; the spec's "Edge Functions" are implemented as TanStack server routes (`/api/public/*`) and server functions, because this stack does not use Supabase Edge Functions.
- Roles live in `public.user_roles` + `has_role()`, never on `profiles`, to prevent privilege escalation.
- All app tables are admin-only via RLS (`has_role(auth.uid(),'admin')`); public writes (clicks, events) go through server routes with the service client after verifying the caller.
- Session lives in browser storage, so the `_authenticated` layout runs client-side (`ssr: false`) and checks the session in `beforeLoad`.
- Shared UI building blocks live in `src/components/app/`; design tokens only in `src/styles.css`.
- Secrets VN_HASH_PEPPER and VN_ENCRYPTION_KEY back API-key hashing and AES-GCM encryption; rotating them invalidates stored keys and tokens.
- Per-user journey tracking (Évolution page) is derived client-side from events via userJourneys() in src/lib/analytics.ts; no extra table, so it always matches the raw events.

- Brand logo is an inline SVG in src/components/app/logo.tsx (LogoMark + Logo) using theme tokens, so it follows light/dark mode; public/favicon.svg mirrors it.
- Mode B migration (direct links + tracker.js) is additive: /r/<code> redirect links stay working with link_mode='redirect'; visits_unified view merges legacy clicks and 'visit' events so historical stats stay consistent.
- Affiliation uses the shared directLinkUrl helper for generated and displayed direct URLs; legacy conversion inserts a new row rather than changing the old code, preserving shared links and history.
- Integration documentation derives public installation values from the selected SaaS and documents both signature formats; private credentials are never loaded into the guide or prompt.
