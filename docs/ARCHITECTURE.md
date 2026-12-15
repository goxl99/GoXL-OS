# Architecture

## Shape
Browser app keeps one in-memory `DB` object (as the original preview did). `js/store.js` flattens it into rows,
diffs against the last snapshot, and writes only changed rows. Load rebuilds `DB` from rows, ordered by `seq`.

## Tables
| table | purpose |
|---|---|
| `clients` | one row per client; `data` jsonb holds plan, projects, hurdles etc. |
| `client_items` | per-client lists: task, meeting, invoice, doc, activity, support, session |
| `org_items` | firm-wide lists: lead, proposal, contract, team, expense, comm, bill |
| `settings` | `ai` config and `db.<name>` blobs (logo, notification settings) |
| `profiles` | one per login: role, status, per-module `access`, `client_id` for portal logins |
| `audit_log`, `ai_usage` | changed-keys audit trail; assistant usage for rate limiting |

## Access (RLS)
* Staff: per-module level none/view/edit from `profiles.access`; Super Admin has everything.
* Append-only kinds (activity, comm) can be added by any active staff.
* Client-portal logins read only their own client: tasks, support, scheduled/approved meetings, issued invoices,
  shared docs, completed/planned sessions. Writes are limited by the `portal_guard` trigger (own tasks' status,
  answer, evidence, comments; shared docs; support messages). Handover acceptance uses `portal_accept_handover`.
* The last active Super Admin cannot be disabled or demoted.
* Files live in the private bucket `client-files`; paths are `<client_id>/<uuid>/<file>` or `_org/...`.

## Sync
Debounced save with retry/backoff; new rows use insert (duplicate id → renumber), changed rows use upsert.
A denied write shows a toast and reloads server state. Refresh polls every 45 s when idle. Last write wins per item.

## Edge functions
* `ai` — active staff only, checks the AI feature switch, hourly rate limit, maps tier → model, logs usage.
* `invite-user` — Super Admin only; invite by email or temporary password (forces change).

## User guide and tour
`js/guide.js` + `css/guide.css`, loaded after `app.js`. Adds the role-aware **User guide** page (sidebar link, command bar, and a
**Guide** tab in the client portal) and the **guided tour**. The tour starts by itself on a person's first sign-in
(Supabase mode only; never in demo mode) and can be replayed from the guide. "Seen" is kept in `localStorage`
(`gxos.tour.v1.<user id>`), so nothing is stored in the database. Guide text is in the `MODULES`, `RECIPES` and
`CLIENT_SECTIONS` arrays at the top of the file: when a module's behaviour changes, update its entry. Test: `tests/e2e/guide_tour.py`.

## Team tasks
Internal tasks not tied to a client: `DB.ttasks` (org_items kind `ttask`, migration `20261211000004_team_tasks.sql`), page permission `tasks`. UI in `js/teamtasks.js` (switch on the Tasks page). Ids are `TT-<random>` so two people adding at once never collide.

## Sales pipeline (leads, proposals, contracts)
`js/sales.js` (loaded after `app.js`, overrides the older list-only handlers there) owns CRM lead editing, the Proposals page and the Contracts page. Proposals move Draft / Sent / Negotiating / Accepted / Rejected; contracts Draft / Sent / Signed / Expired / Terminated. Moving either forward moves the linked lead forward in CRM, never back. Contracts can print a draft agreement from the client's plan and payment milestones and can hold the signed file (stored under the client's folder, so it needs Documents, Tasks or Clients edit access). Edit rights follow the page level (`proposals`, `contracts`, `crm`); the database enforces the same. Tests: `tests/e2e/sales_pipeline.py`.

**Lifecycle rule: lead until signed and paid.** The order is meeting, proposal, contract Signed plus advance received, then "Create project code". A client row (and its `GXL-C-nnnn` code) is created only by that last step (`activate()` in `sales.js`, reached from the contract or the lead). Before it, proposals and contracts carry `lead` and no `cid`. A contract holds `adv: {pct, amount, on, ref}` (amount is what arrived, incl. GST); "received" means amount > 0 and a valid date. Activation moves the lead to Client onboarding, links lead, proposals and contract to the new client, copies the lead-stage files into its documents, and writes the advance as a paid invoice flagged `advance: true`; building the project plan later (`ACT.intGo`) keeps that payment on the first milestone and reuses the existing proposal. The project-plan builder (`Build project plan`) only offers clients that already have a code.

**Upload and read.** The proposal and contract forms take a file (PDF, photo, Word `.docx`, text). PDFs and photos go to the `ai` function as they are; `.docx` is unzipped in the browser (`DecompressionStream`) and sent as text. The answer only fills the form (feature name `extract`, switchable under Integrations, AI plugin); nothing is saved until Save. Files for a lead are stored under `_sales/<uuid>/` in the `client-files` bucket; migration `20261211000006_sales_files.sql` lets staff with Proposals, Contracts or CRM access read and write that folder (clients never can). Tests: `tests/e2e/sales_upload.py`, `tests/db/rls.test.sql`.

## WhatsApp
See `docs/WHATSAPP.md`: `whatsapp` edge function, `whatsapp_messages` table, `js/whatsapp.js` (Communication → WhatsApp inbox and the Integrations card).

## Known limits
No realtime (polling), no streaming AI replies, last-write-wins, CSP needs `'unsafe-inline'` (inline handlers),
the assistant sends workspace JSON to Anthropic when used. Edge functions are not yet deployed or type-checked.

## Undo for money entries
`js/undo.js` wraps the finance actions (issue invoice, record payment, payment plan, invoice editor, expenses, bills). It records which records each action changed and Undo restores only those records; a record changed since is left alone. History is per browser session (30 entries). Emails already sent are not recalled.

## Add past invoice
`js/pastinv.js` adds an "Add past invoice" button (Invoices page and client Invoices tab): client, optional old number, amount, GST, dates, payment received, file. Stored as a normal invoice with `past:true`. Migration `20261211000008_past_invoice_quiet.sql` stops notification emails for past invoices (apply it, otherwise staff and the client may be emailed).

## Accounts: expense groups and the CA section
- `ECGRP` in app.js groups the expense categories (`ECATS` is the flat list used by the scan prompts). Expenses in `Assets`/`Equipment` carry a `dep` (asset class for depreciation; rates are only a label, the CA confirms them). Bills scanned inside "New expense" are stored in `_org` like bills uploaded on the Bills page, so they can go into the CA pack.
- `js/ca.js`: the CA section, opened from Accounts overview (no separate permission: it uses `accdash`). One record per month in `DB.cabatches` (org_items kind `cabatch`, id `YYYY-MM`; year-end ticks use id `FY2026-27`), migration `20261212000001_ca_batches.sql`. Month data (invoices by invoice date, payments by paid-on date, expenses and bills by date) is calculated live, never stored. "Download CA pack" builds an `.xlsx` and a zip in the browser (store-only zip, CRC32) and fetches each stored bill/proof through `GXFiles.url`; entries without a stored file are listed in `Missing files.txt`.

## Meeting flow (plan, request, complete, session)
`js/meetflow.js` + migration `20261212000002_meeting_flow.sql`. A meeting is a `client_items` record of one client: status `Requested` (from a client login, `from:'client'`) -> `Scheduled` (team confirms with date/time/mode; or planned directly) -> `Declined` / `Cancelled`, or "Mark completed" -> a `Completed` session is created (`session.mid` = meeting id, `meeting.sn` = session number) and the meeting continues in the transcript/minutes flow (`Awaiting transcript` ...). Planned meetings store a real `date` and keep `day` (relative to the client start) in step for the older code. In a session, decisions carry `by:'goxl'|'client'`; the team's review is `rev {t,by,date}` (shown to the client) and the client's review is `fb`. `portal_guard` lets a client insert only a `Requested` meeting, and change only `decisions` (confirm theirs-to-confirm, append their own, never edit) and `fb` on a session. Known gap: a client login can read a session's whole JSON, including the internal `notes` field.

## Client filter
`js/clientfilter.js`: a "Client" switch in the top bar (staff only, remembered in localStorage) that limits the client pages (overview, tasks, calendar, support, clients, meetings, invoices, payments, expenses, bills, accounts, documents, reports) to one client. `render()` is wrapped: the page is built from a filtered view of `DB.clients`, `expenses` and `bills` (by client id), then the full data is put back at once; any `save()` during that moment is held and run after the restore, so nothing is ever saved filtered. Org-only pages (CRM, proposals, contracts, team, users, settings) and the CA section are not filtered. Team tasks are internal and not tied to a client, so they are not filtered.

## Journey so far
`web/goxlos/js/journey.js` adds a "Journey so far" card to the top of every client's Overview. The list is `c.journey = [{id, d, t, st}]` inside `clients.data` (no migration): `d` is `YYYY-MM-DD`, `YYYY-MM` or empty, `st` is `done | next | stuck`. It is sorted by date with undated items last. Staff with edit access to Clients can add and remove milestones. Used to record the history of clients who started before GoXL OS.

## Client board refinements
`web/goxlos/js/refine.js` (loaded before `journey.js`):
- **Financial goal** card on every client's Overview (also for a client with no plan yet, and on the Launch dashboard): `c.fin = {goal, label, by, achieved, note, asOf, hist:[{d,a,n}]}` inside `clients.data` (no migration). "Achieved till date" updates are kept in `hist` (last 24). The Clients list has a "Goal · achieved" column.
- **Launch to Growth**: switching a client to the Growth Command Center moves every unfinished launch task into `c.tasks` (owner, due day, priority, deliverable and dependency kept in the description; `carry: "<board>|<launch id>"`), and marks the launch copy `mv: <growth id>`, `hold: 'stopped'`, so it drops out of the launch figures. Switching back returns them (a task finished in Growth comes back as Done). `ACT.intGo` keeps `carry` tasks when the Growth plan is built or replaced.
- **Build new project**: a button in the Clients list header and on each client that has no plan; the client workspace header says the same.

Document intake (`sales.js`, `GXDocRead`): PDF and photos go to GoXL Intelligence as they are; Word, Excel, PowerPoint (slides and speaker notes), OpenDocument, RTF, HTML and text are unzipped or stripped in the browser and sent as text. Old `.doc`, `.xls` and `.ppt` ask for a re-save.

## WhatsApp meeting-reschedule agent

`supabase/functions/whatsapp/agent.ts` (pure decisions) + `runAgent` in `index.ts`. When a saved client number writes
and the settings row `agent` is `{ "enabled": true }`, Claude (Haiku, `ANTHROPIC_API_KEY` secret) reads the message into
`{intent, date, time, confidence}`. The agent replies by itself only if it is a confident reschedule, on a future
working day (Mon-Sat, 09:00-19:00 IST, within 21 days) and the exact slot is free in every GoXL OS meeting and, when a
Google connection exists, in Google Calendar (`freeBusy`). It then replies to the client, moves the meeting (the existing
trigger syncs Google), and WhatsApps the owner (`WHATSAPP_ALERT_NUMBERS`). Everything else is not answered: the owner
gets "needs you" with free alternatives. `agent_log` (unique `wa_message_id`) makes it idempotent and is the audit trail.
Off switch: set `agent.enabled` to false, or the secret `AGENT_ENABLED=false`. Owner notes outside the 24h window use the
templates `goxl_agent_replied` and `goxl_agent_needs_you` (two variables: client, detail).
Google busy times need the `calendar.freebusy` scope: the owner reconnects Google Calendar once.
