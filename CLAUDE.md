# GoXL OS: guide for Claude

Company and client OS for GoXL Consulting (Vadodara). Plain HTML/CSS/JS, no framework, no build step.
Backend: Supabase in ap-south-1 (Mumbai). Hosting: Cloudflare Pages at www.goxl.in/goxlos/.

## Rules
- Keep it plain HTML/JS. Do not add a framework, bundler or build step.
- Do not change the UI/UX unless asked; `css/app.css` is the original preview CSS.
- Never create or change anything in Supabase or Cloudflare without the owner confirming first.
- Secrets (Anthropic key) live only in edge-function secrets. The anon key in `config.js` is public by design.
- Commit only when asked.

## Layout
- `web/goxlos/js/app.js`: the app (one in-memory `DB`). `store.js`: Supabase sync (flatten, diff, push). `auth.js`: login screens. `ai.js`: `window.claude` shim to the `ai` function. `boot.js`: demo vs Supabase start-up.
- `supabase/migrations/`: schema, RLS, storage. `supabase/functions/`: `ai`, `invite-user`.
- Empty `config.js` = demo mode (`GX_DEMO`), sample data in localStorage. Sample injectors in app.js must stay gated by `GX_DEMO`.
- Derived fields such as `_off` must never be persisted (see `clean()` in store.js).

## Data rules
- Adding a new list kind means: `client_items` or `org_items` kind check, `item_page()` mapping, RLS, flatten/buildDB in store.js, and a test.
- Portal (client) logins can only write what `portal_guard` allows. Change the trigger and its tests together.

## Tests
- `tests/db/run.sh` needs PGHOST/PGPORT/PGUSER for a throwaway Postgres 16; expects "0 failed".
- `python3 tests/serve.py 8788`, then `python3 tests/e2e/{smoke_demo,smoke_empty,store_roundtrip,auth_flow}.py` (Playwright + Chrome).
- Run all of them after any change to app.js, store.js or the migrations.

See `docs/ARCHITECTURE.md`, `docs/DEPLOY.md`, `docs/SECURITY.md`.
