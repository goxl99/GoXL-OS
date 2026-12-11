# Google Calendar sync

- Google Cloud project `goxl-os` (goxloffice@gmail.com), OAuth client "GoXL OS Calendar" (Web). Redirect URI:
  `https://zlyaofumahekjwrvyzbl.supabase.co/functions/v1/gcal/callback`.
- Scope: `calendar.events.owned` (+ `openid email`). Public client ID is in `web/goxlos/config.js` (`googleClientId`).
- Secret: `GOOGLE_CLIENT_SECRET` in Supabase Edge Function Secrets (never in the repo).
- Function `supabase/functions/gcal`: /start, /callback, /status, /disconnect (signed-in users) and /sync (database trigger, shared secret).
- Tables `calendar_connections` (tokens) and `calendar_events` (meeting to event) have RLS on with no policies: only the service role reads them.
- Trigger `calendar_sync_client_items` tells `gcal` when a meeting changes. Vault secrets used: `gcal_url`, `notify_secret`.
- Connections: one shared GoXL calendar (Super Admin or Founder), one per team member (meetings whose owner `by` matches their name), one per client portal login (that client's meetings).
- Only meetings with status Scheduled are synced; deleting or cancelling a meeting removes the events.
- Testing mode: only Google accounts listed as test users can connect, and sign-in expires after 7 days. To go to production: publish the app and submit for verification (privacy page: https://www.goxl.in/goxlos/privacy/).
