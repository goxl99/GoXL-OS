# Claude connector (MCP)

Lets team members use GoXL OS from Claude. Each person signs in with their own GoXL OS login; Claude then acts as that person, so row-level security applies exactly as in the app. Client-portal logins and disabled users are refused.

- Function: `supabase/functions/mcp` (Streamable HTTP, stateless, `verify_jwt = false` because it validates the token itself).
- Approval page: `web/goxlos/authorize/` (Supabase OAuth server redirects here).
- Tools: list_clients, get_client, list_client_items, list_org_items (read; org kinds include `comm`, the communication log), list_whatsapp_chats, get_whatsapp_thread (read); add_task, update_task, add_client_note, add_meeting_transcript, set_client_status, send_whatsapp (write).
- WhatsApp from Claude: ask Claude "who is waiting for a reply?", it lists the chats (`awaiting_reply`, `window_open`), reads the thread and drafts an answer. `send_whatsapp` posts to the app's own `whatsapp/send` function with your token, so it needs Communication edit access and the 24-hour rule applies (otherwise use an approved template). The tool tells Claude to send only text you have seen and approved. Replies are saved in Communication like any other, with you as the sender. Email is not sent from the connector; use Claude's Gmail connector for that.
- In the app, the WhatsApp reply box has **Suggest reply**: GoXL Intelligence reads the last messages and fills the box with a draft (feature `assistant`); a person edits and presses Send.
- Wispr Flow: ask Claude to read a meeting from Wispr Flow and file it with add_meeting_transcript. It lands in Meetings as "Awaiting transcript" with the text filled in; press Generate minutes in GoXL OS and approve. Nothing is sent automatically.
- Not offered: deletes, user or role changes, invoices, payments, expenses, bills.

## Setup (needs the owner's go-ahead: it changes Supabase)
1. Supabase → Authentication → OAuth Server: enable it, set the Authorization Path to `/goxlos/authorize/` (site URL is `https://www.goxl.in/goxlos/`), allow dynamic client registration.
2. Deploy: `supabase functions deploy mcp --no-verify-jwt` (redeploy after adding tools; Claude then needs to refresh the connector's tool list).
3. Rebuild and push the `hostinger` branch (`hosting/build-hostinger-branch.sh`) so the approval page is live.
4. In Claude: Settings → Connectors → Add custom connector → `https://zlyaofumahekjwrvyzbl.supabase.co/functions/v1/mcp`.
