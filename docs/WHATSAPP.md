# WhatsApp (Business Cloud API)

Clients write to GoXL's WhatsApp Business number; the message appears in **Communication → WhatsApp** and the team can reply
from GoXL OS. Outgoing alerts and reminders go out as approved templates.

## How it works
- `supabase/functions/whatsapp` (verify_jwt = false) has three routes:
  - `GET/POST /webhook`: Meta's callback. The GET is Meta's one-time verify-token check. Every POST is checked against the
    app secret (`X-Hub-Signature-256`) before anything is stored. Incoming messages and delivery receipts go into
    `whatsapp_messages`. Retries are harmless (`wa_message_id` is unique). The team gets an email that names the sender, never the text.
  - `POST /send`: signed-in staff with Communication **edit** access. Free text only within 24 hours of the person's last
    message (WhatsApp's rule, also enforced here); otherwise an approved template name + variables.
  - `POST /status`: which secrets are set (never the values). Drives the Integrations card.
- `whatsapp_messages` is written only by the function (service role). Staff with Communication access can read it; nobody can edit or delete from the app.
- Numbers are stored as digits only and matched to clients **at read time** from Communication → Contacts (last 10 digits), so fixing a number re-links old messages.
- The browser never holds a WhatsApp token. UI: `web/goxlos/js/whatsapp.js`.

## Secrets (Supabase → Edge Functions → Secrets; the person who owns the account types them)
| Name | Where it comes from |
|---|---|
| `WHATSAPP_TOKEN` | System user token (permanent). Meta Business settings → Users → System users → Generate token, with `whatsapp_business_messaging` and `whatsapp_business_management` |
| `WHATSAPP_PHONE_NUMBER_ID` | developers.facebook.com → your app → WhatsApp → API Setup |
| `WHATSAPP_APP_SECRET` | App settings → Basic → App secret |
| `WHATSAPP_VERIFY_TOKEN` | Any long random string you make up. Paste the same string into Meta's webhook form |
| `WHATSAPP_API_VERSION` | Optional, default `v23.0` |
| `WHATSAPP_ALERT_NUMBERS` | Optional. Your own number(s) that get a WhatsApp alert when a client writes, e.g. `9687033999` (10 digits = India, `91` is added). Several: separate with commas |
| `WHATSAPP_ALERT_TEMPLATE` | Optional. Name of an approved Utility template with one variable (`{{1}}` = the sender's name). Used when you have not written to GoXL's number in the last 24 hours. Language in `WHATSAPP_ALERT_TEMPLATE_LANG` (default `en`) |

## Meta setup (screens change often; names may differ slightly)
1. developers.facebook.com → My Apps → Create app → type **Business** → add the **WhatsApp** product, linked to GoXL's Meta business portfolio.
2. WhatsApp → API Setup: add GoXL's own number (it cannot also be in use on a normal WhatsApp account unless Meta's coexistence option is used) and verify it by code.
3. Create the system user and token as in the table, and assign it the WhatsApp account.
4. WhatsApp → Configuration → Webhook: Callback URL = `https://<project>.supabase.co/functions/v1/whatsapp/webhook` (also shown in Integrations), Verify token = `WHATSAPP_VERIFY_TOKEN`. Click Verify, then subscribe to the **messages** field.
5. WhatsApp Manager → Message templates: create the templates GoXL will use (category Utility), for example `task_reminder` with body variables `{{1}}`, `{{2}}`. Wait for approval. Business-started messages can only use approved templates.
6. Switch the app to **Live** and complete business verification to message real clients beyond the test-number allowlist.

## Alerts on your own WhatsApp
When a client writes, GoXL OS also WhatsApps each number in `WHATSAPP_ALERT_NUMBERS`: "New WhatsApp message from <client>. Open GoXL OS, Communication, WhatsApp." It names the client, never the text. The "Notify the team" setting switches it off together with the emails.
- WhatsApp only allows free text for 24 hours after that number last wrote to GoXL's number. Keep the alert alive by sending any message ("hi") to GoXL's number once a day, or add the approved template above so alerts go out at any time (needs a payment method in Meta billing).
- With neither, the alert is skipped (the message is still stored and the emails still go out). A message that comes from an alert number is never alerted back.
- Alerts are saved in Communication → WhatsApp as a conversation with your number, so you can see whether they were delivered.

## Rules worth knowing
- 24-hour window: after a client's last message, free-text replies work for 24 hours. Then only templates.
- A client's number must be saved with the country code (+91 for India) under Contacts.
- Meta charges per conversation/template message. See Meta's current price list.

## Tests
`node --experimental-strip-types --import ./tests/functions/register.mjs tests/functions/whatsapp.test.mjs` (function), `tests/db/run.sh` (table, RLS), `tests/e2e/whatsapp_ui.py` (screen).
