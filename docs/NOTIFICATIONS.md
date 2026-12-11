# Email notifications

When a task, document, invoice or meeting is created (or a task/invoice/meeting changes status, or a task gets a comment), a trigger queues a row in `notification_queue` and calls the `notify` function, which sends the email through Resend.

- Client activity → GoXL team (Super Admin, Founder / Director, Project Manager).
- GoXL activity → that client's portal logins, only for items the client can see (tasks owned by Client, shared documents, invoices, meetings).
- Super Admins get a copy of every email. One email per item and event every 10 minutes at most.
- Emails contain the client name, item title, status and who did it. No file contents, no invoice line items.
- Switch off: set `settings` row `notify` to `{"enabled": false}`.

## Setup (changes Supabase, needs the owner's go-ahead)
1. Resend: domain `send.goxl.in` verified; API key created by the owner.
2. Edge function secret `RESEND_API_KEY` (the owner adds it).
3. Deploy `notify` (`--no-verify-jwt`).
4. Apply the migration `20261211000001_notifications.sql`.
5. Create two vault secrets: `notify_secret` (random, generated in SQL, never leaves the database) and `notify_url`
   (`https://<project>.supabase.co/functions/v1/notify`). Until both exist the trigger only fills the queue.
