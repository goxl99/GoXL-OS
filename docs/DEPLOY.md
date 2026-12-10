# Deploy

## 1. Supabase (Mumbai)
1. Create a project in region **ap-south-1 (Mumbai)**; note the project ref, URL and anon (publishable) key.
2. `npm i -g supabase` then:
   ```
   supabase login
   supabase link --project-ref <ref>
   supabase db push
   supabase config push
   ```
3. Secrets:
   ```
   supabase secrets set ANTHROPIC_API_KEY=... ALLOWED_ORIGINS=https://www.goxl.in,https://goxl.in SITE_URL=https://www.goxl.in/goxlos/
   supabase functions deploy ai
   supabase functions deploy invite-user
   ```
4. Auth → Users → **Add user** (your email + password). Then in the SQL editor:
   `select public.bootstrap_owner('you@goxl.in','Your Name');`
5. Auth → SMTP: set up your own SMTP so invite and reset mails are reliable. Keep signups disabled.

## 2. Configure the app
Edit `web/goxlos/config.js`: set `supabaseUrl` and `supabaseAnonKey` (the anon key is public by design; RLS protects data).

## 3. Cloudflare
Workers & Pages → connect the GitHub repo. Build command empty, deploy command `npx wrangler deploy`; the root `wrangler.jsonc` serves `web/` (app at `/goxlos/`).
(A classic Pages project also works: build command empty, output directory `web`.)
If `www.goxl.in` is hosted elsewhere, attach the Pages project to a subdomain, or deploy `cloudflare/worker.js`
(edit `PAGES_ORIGIN`) with the route `www.goxl.in/goxlos*`.

## 4. First login
Open `/goxlos/`, sign in, then Users → add your team and client logins. Settings → Backup exports everything as JSON.
