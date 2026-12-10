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

## Known limits
No realtime (polling), no streaming AI replies, last-write-wins, CSP needs `'unsafe-inline'` (inline handlers),
the assistant sends workspace JSON to Anthropic when used. Edge functions are not yet deployed or type-checked.
