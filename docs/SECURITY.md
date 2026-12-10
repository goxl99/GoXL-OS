# Security notes
* Signups disabled; logins are created by a Super Admin only.
* Every table has RLS; client logins are isolated to their own client and cannot write staff data.
* The Anthropic key lives only in an edge-function secret, never in the browser.
* Private storage bucket, 120 s signed URLs.
* `_headers` sets CSP, frame denial, nosniff, referrer and permissions policies; the app is `noindex`.
* Login errors are generic; password reset gives the same answer for any email.
* Assistant use sends workspace data to Anthropic; switch it off in Settings if clients' data must not leave.
