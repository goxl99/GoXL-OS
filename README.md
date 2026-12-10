# GoXL OS

Company and client operating system for GoXL Consulting Solutions: CRM, proposals, contracts, clients, tasks,
client portal, meetings with AI minutes, invoices, expenses, bills, users and roles, and a Claude assistant.

Plain **HTML, CSS and JavaScript**. No framework, no build step. Backend is **Supabase (Mumbai, ap-south-1)**.
Hosting target is **Cloudflare Pages** at `https://www.goxl.in/goxlos/`.

```
web/goxlos/        the app (index.html, css/, js/, vendor/, config.js)
web/_headers       security headers (CSP etc.) for Cloudflare Pages
supabase/          migrations (schema, RLS, storage), edge functions (ai, invite-user), config.toml
cloudflare/        optional Worker to mount /goxlos on www.goxl.in
tests/             DB (RLS) tests, browser tests, local static server
docs/              ARCHITECTURE.md, DEPLOY.md, SECURITY.md
```

## Try it now (demo mode)
`config.js` ships empty, so the app runs entirely in your browser on sample data, exactly like the preview.

    python3 tests/serve.py 8788      # open http://localhost:8788/goxlos/

## Go live
Follow `docs/DEPLOY.md` (Supabase project, migrations, functions, first admin, Cloudflare Pages).

## Tests
    tests/db/run.sh                      # 69 RLS/trigger checks on a throwaway Postgres 16
    python3 tests/e2e/smoke_demo.py      # every module renders (needs Playwright + Chrome, server on :8788)
    python3 tests/e2e/store_roundtrip.py # sync layer against an in-memory fake Supabase
    python3 tests/e2e/auth_flow.py       # login, roles, portal, forced password change
