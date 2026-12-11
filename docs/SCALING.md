# Running GoXL OS with 200 to 300+ logins

Measured on a local Postgres 16 (2 cores) with 300 clients, 300 client logins, 13 staff and about 35,700 client items
(`/tmp`-style seed; recipe below). Your Supabase plan will differ, so treat the numbers as proportions.

| What | Before | After |
|---|---|---|
| A client login reading its own ~60 rows | 2,217 ms (scanned all 35,700 rows, 2 profile lookups per row) | 14 ms |
| Staff counting all items | ~2,000 ms | 24 ms |
| Polling every 45 s, per open tab | full download of everything the person can see | 5 small count/newest-change checks; full download only when something changed |
| Loading 36k rows | pages fetched one after another | pages fetched 6 at a time |
| Tasks Kanban with 18,900 tasks | 1,268 ms per redraw, 19k cards in the page | 142 ms, 40 cards per column plus "Show more" |

## What changed
- `20261211000005_rls_performance.sql`: `readable_kinds()` / `writable_kinds()` and `(select ...)`-wrapped helpers in every policy, so Postgres works out who you are once per query instead of once per row. Who can see or change what is identical (all 111 database checks pass). New kinds of record must be added to `item_kinds()` as well as `item_page()` (a test fails if one is missing a page).
- `store.js`: parallel paging, `fingerprint()` based polling with 40 to 55 s random spacing, unique ordering of profiles.
- `app.js`: Kanban column cap; dates that were fixed to December 2026 now follow today (invoice due date, new lead follow-up, launch task dates, project start default).
- `invite-user`: the duplicate-email check no longer treats `_` and `%` as wildcards.

## Limits that remain (not code)
- Staff still download every client's rows into the browser. Fine to roughly 300 clients; past about 1,000 clients the staff view needs server-side paging (a bigger change).
- Email: invitations and notifications go through Supabase Auth email and Resend. Free plans allow only a handful of invitations per hour and 100 emails a day. Use a custom SMTP sender for Supabase Auth and a paid Resend plan before inviting 300 clients. A client action emails every Super Admin, Founder and Project Manager, one message each.
- A client login can read its whole client record through the API, including hurdles not marked "share with client". Moving internal fields out of that record, or serving clients a filtered view, is the fix.

## Re-running the load test
Seed `client_items` and `org_items` with the volumes above in a throwaway database that has the migrations applied, then time
`select count(*) from client_items` as a staff login and as a client login (set `request.jwt.claim.sub` and `set role authenticated`).
