// GoXL OS connector for Claude (Model Context Protocol, Streamable HTTP, stateless).
// Every call runs as the signed-in person (their Supabase OAuth token), so row-level security applies
// exactly as in the app. Client-portal logins are refused. No delete tools, no user or role changes,
// and no invoice or payment writes are offered. WhatsApp messages are sent through the same `whatsapp/send` function the
// app uses, with the person's own token, so the role check (Communication, edit) and the 24-hour rule apply unchanged.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SELF = `${URL_}/functions/v1/mcp`;
const PROTO = "2025-06-18";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
};
const send = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", ...extra } });

const READ_CLIENT_KINDS = ["task", "meeting", "invoice", "doc", "activity", "support", "session"];
const READ_ORG_KINDS = ["lead", "proposal", "contract", "expense", "bill", "comm"];
const MEETING_TYPES = ["Discovery meeting", "Founder session", "Weekly review", "Strategy meeting", "Operations meeting", "Team meeting", "Site visit", "Internal meeting"];
const TASK_STATUS = ["week", "backlog", "all", "done"];
const today = () => new Date().toISOString().slice(0, 10);
const cap = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

type Ctx = { auth: string };
type Tool = { name: string; description: string; inputSchema: Record<string, unknown>; run: (sb: SupabaseClient, a: any, ctx: Ctx) => Promise<unknown> };
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const str = (description: string) => ({ type: "string", description });

const tools: Tool[] = [
  {
    name: "list_clients",
    description: "List GoXL clients (id, code, name, status). Optional text search on name or code.",
    inputSchema: obj({ query: str("Part of a client name or code"), status: str("Exact status") }),
    run: async (sb, a) => {
      let q = sb.from("clients").select("id,code,name,status").order("code").limit(200);
      if (a.status) q = q.eq("status", cap(a.status, 40));
      if (a.query) { const t = cap(a.query, 60).replace(/[%,()]/g, " "); q = q.or(`name.ilike.%${t}%,code.ilike.%${t}%`); }
      const { data, error } = await q; if (error) throw error; return data;
    },
  },
  {
    name: "get_client",
    description: "Full record of one client, including its profile data.",
    inputSchema: obj({ client_id: str("Client id from list_clients") }, ["client_id"]),
    run: async (sb, a) => {
      const { data, error } = await sb.from("clients").select("id,code,name,status,data").eq("id", cap(a.client_id, 60)).maybeSingle();
      if (error) throw error; if (!data) throw new Error("Client not found or not visible to you"); return data;
    },
  },
  {
    name: "list_client_items",
    description: `Items that belong to one client. kind is one of: ${READ_CLIENT_KINDS.join(", ")}. Tasks have a status of week, backlog, all or done.`,
    inputSchema: obj({ client_id: str("Client id"), kind: str("Item kind"), status: str("Optional status filter"), limit: { type: "integer", description: "Max rows, default 50, up to 200" } }, ["client_id", "kind"]),
    run: async (sb, a) => {
      if (!READ_CLIENT_KINDS.includes(a.kind)) throw new Error("Unknown kind");
      let q = sb.from("client_items").select("key,data,updated_at").eq("client_id", cap(a.client_id, 60)).eq("kind", a.kind)
        .order("seq", { ascending: false }).limit(Math.min(Math.max(+a.limit || 50, 1), 200));
      if (a.status) q = q.eq("status", cap(a.status, 40));
      const { data, error } = await q; if (error) throw error; return data;
    },
  },
  {
    name: "list_org_items",
    description: `Company-wide records. kind is one of: ${READ_ORG_KINDS.join(", ")}.`,
    inputSchema: obj({ kind: str("Record kind"), limit: { type: "integer", description: "Max rows, default 50, up to 200" } }, ["kind"]),
    run: async (sb, a) => {
      if (!READ_ORG_KINDS.includes(a.kind)) throw new Error("Unknown kind");
      const { data, error } = await sb.from("org_items").select("key,data,updated_at").eq("kind", a.kind)
        .order("seq", { ascending: false }).limit(Math.min(Math.max(+a.limit || 50, 1), 200));
      if (error) throw error; return data;
    },
  },
  {
    name: "list_whatsapp_chats",
    description: "WhatsApp conversations with clients and contacts, newest first: who wrote, the last message, how many are unread, whether the person is waiting for a reply, and whether the 24-hour reply window is still open (free-text replies only work while it is open). Use awaiting_reply_only to see just the chats that need an answer.",
    inputSchema: obj({ awaiting_reply_only: { type: "boolean", description: "Only chats whose last message is from them" }, limit: { type: "integer", description: "Max chats, default 20, up to 50" } }),
    run: async (sb, a) => {
      const { data: rows, error } = await sb.from("whatsapp_messages").select("wa_id,direction,body,kind,profile_name,status,read_at,ts").order("ts", { ascending: false }).limit(800);
      if (error) throw error;
      const { data: ct } = await sb.from("settings").select("data").eq("key", "db.contacts").maybeSingle();
      const { data: clients } = await sb.from("clients").select("id,name");
      const last10 = (x: unknown) => String(x ?? "").replace(/\D/g, "").slice(-10);
      const byPhone = new Map<string, string>();
      for (const [id, k] of Object.entries<any>((ct?.data as any)?.v?.c ?? {})) if (last10(k?.phone).length >= 7) byPhone.set(last10(k.phone), id);
      const chats = new Map<string, any>();
      for (const m of rows ?? []) {     // newest first, so the first row seen for a number is its last message
        let c = chats.get(m.wa_id);
        if (!c) {
          const cid = byPhone.get(last10(m.wa_id)) ?? null;
          c = { wa_id: m.wa_id, client_id: cid, client: (clients ?? []).find((x) => x.id === cid)?.name ?? null, name: m.profile_name ?? null,
            last_at: m.ts, last_from: m.direction === "in" ? "them" : "us", last_text: String(m.body ?? "").slice(0, 300), unread: 0, awaiting_reply: m.direction === "in", window_open: false, _lastIn: null };
          chats.set(m.wa_id, c);
        }
        if (!c.name && m.profile_name) c.name = m.profile_name;
        if (m.direction === "in") { if (!c._lastIn) c._lastIn = m.ts; if (!m.read_at) c.unread++; }
      }
      let out = [...chats.values()].map((c) => {
        const w = c._lastIn ? Date.now() - Date.parse(c._lastIn) < 24 * 3600 * 1000 : false;
        const { _lastIn, ...rest } = c; return { ...rest, window_open: w, last_inbound_at: _lastIn };
      });
      if (a.awaiting_reply_only) out = out.filter((c) => c.awaiting_reply);
      return out.slice(0, Math.min(Math.max(+a.limit || 20, 1), 50));
    },
  },
  {
    name: "get_whatsapp_thread",
    description: "The messages of one WhatsApp conversation, oldest first. Read this before drafting a reply. Does not mark anything as read.",
    inputSchema: obj({ wa_id: str("The number from list_whatsapp_chats, digits only with country code"), limit: { type: "integer", description: "Last N messages, default 30, up to 100" } }, ["wa_id"]),
    run: async (sb, a) => {
      const wa = String(a.wa_id ?? "").replace(/\D/g, "");
      if (wa.length < 7 || wa.length > 15) throw new Error("wa_id must be a phone number with country code");
      const { data, error } = await sb.from("whatsapp_messages").select("direction,body,kind,status,error,ts").eq("wa_id", wa)
        .order("ts", { ascending: false }).limit(Math.min(Math.max(+a.limit || 30, 1), 100));
      if (error) throw error;
      return (data ?? []).reverse();
    },
  },
  {
    name: "send_whatsapp",
    description: "SENDS a real WhatsApp message from GoXL's number right now; it cannot be unsent. Only call this after the person has seen the exact text in this conversation and said to send it, and send nothing they did not approve. Use it for a reply or a new message. Free text works only within 24 hours of the other person's last message; otherwise give an approved template name (with variables) instead of text. The send is made as the signed-in person and needs Communication edit access.",
    inputSchema: obj({
      to: str("WhatsApp number with country code, e.g. 919876543210"), text: str("The message text (up to 4096 characters). Omit when using a template."),
      template: str("Approved template name (lowercase letters, numbers, underscores)"), lang: str("Template language code, default en"),
      params: { type: "array", items: { type: "string" }, description: "Template variable values, in order" },
    }, ["to"]),
    run: async (_sb, a, ctx) => {
      const body: Record<string, unknown> = { to: String(a.to ?? "") };
      if (a.template) { body.template = cap(a.template, 200); body.lang = cap(a.lang, 10) || "en"; body.params = Array.isArray(a.params) ? a.params.map((p: unknown) => cap(p, 1024)) : []; }
      else body.text = cap(a.text, 4096);
      const r = await fetch(`${URL_}/functions/v1/whatsapp/send`, { method: "POST", headers: { authorization: ctx.auth, apikey: ANON, "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (!r) throw new Error("Could not reach the WhatsApp function. Nothing was sent.");
      if (!r.ok) throw new Error(d?.message ?? `WhatsApp refused the message (${r.status}). Nothing was sent.`);
      return { sent: true, to: String(a.to ?? "").replace(/\D/g, ""), message_id: d?.id ?? null };
    },
  },
  {
    name: "add_task",
    description: "Create a task for a client, in the same shape the GoXL OS app uses. owner is GoXL or Client.",
    inputSchema: obj({
      client_id: str("Client id"), title: str("Task title"), owner: { type: "string", enum: ["GoXL", "Client"] },
      who: str("Person responsible (optional)"), priority: { type: "string", enum: ["Low", "Medium", "High"] },
      due_days: { type: "integer", description: "Days from the client's start date (optional, default 10)" }, desc: str("Details (optional)"),
    }, ["client_id", "title"]),
    run: async (sb, a) => {
      const cid = cap(a.client_id, 60), title = cap(a.title, 300);
      if (!title) throw new Error("Title is required");
      // Task numbers run across all clients. Read the newest rows (a plain select stops at 1000 rows and could miss the highest
      // number), and if someone else took the number a moment ago, move to the next one.
      const { data: all, error: e0 } = await sb.from("client_items").select("key").eq("kind", "task").like("key", "T-%")
        .order("seq", { ascending: false }).limit(1000);
      if (e0) throw e0;
      let m = 0; for (const r of all ?? []) m = Math.max(m, parseInt(String(r.key).slice(2)) || 0);
      let id = "", error: { code?: string; message: string } | null = null;
      for (let tries = 0; tries < 5; tries++) {
        id = "T-" + String(m + 1 + tries).padStart(3, "0");
        const t = {
          id, title, stage: 1, deliv: "", owner: a.owner === "Client" ? "Client" : "GoXL", who: cap(a.who, 80),
          type: "action", priority: ["Low", "Medium", "High"].includes(a.priority) ? a.priority : "Medium",
          due: Math.min(Math.max(+a.due_days || 10, 1), 1000), status: "week", evidence: "", answer: "",
          comments: [{ by: "Claude (connector)", d: today(), text: "Created through the Claude connector." }], desc: cap(a.desc, 4000), files: [],
        };
        ({ error } = await sb.from("client_items").insert({ client_id: cid, kind: "task", key: id, data: t }));
        if (!error || error.code !== "23505") break;
      }
      if (error) throw error; return { created: id, title };
    },
  },
  {
    name: "update_task",
    description: "Change a task's status (week, backlog, all, done), priority or add a comment. Matches the task by id such as T-012.",
    inputSchema: obj({
      client_id: str("Client id"), task_id: str("Task id, e.g. T-012"),
      status: { type: "string", enum: TASK_STATUS }, priority: { type: "string", enum: ["Low", "Medium", "High"] }, comment: str("Comment to add"),
    }, ["client_id", "task_id"]),
    run: async (sb, a) => {
      const cid = cap(a.client_id, 60), key = cap(a.task_id, 40);
      const { data: row, error } = await sb.from("client_items").select("data").eq("client_id", cid).eq("kind", "task").eq("key", key).maybeSingle();
      if (error) throw error; if (!row) throw new Error("Task not found or not visible to you");
      const d = row.data as any;
      if (a.status) { if (!TASK_STATUS.includes(a.status)) throw new Error("Bad status"); d.status = a.status; }
      if (a.priority) d.priority = a.priority;
      if (a.comment) d.comments = [...(d.comments ?? []), { by: "Claude (connector)", d: today(), text: cap(a.comment, 2000) }];
      const { error: e2 } = await sb.from("client_items").update({ data: d }).eq("client_id", cid).eq("kind", "task").eq("key", key);
      if (e2) throw e2; return { updated: key, status: d.status, priority: d.priority };
    },
  },
  {
    name: "add_client_note",
    description: "Add a line to a client's activity log.",
    inputSchema: obj({ client_id: str("Client id"), text: str("The note") }, ["client_id", "text"]),
    run: async (sb, a) => {
      const text = cap(a.text, 2000); if (!text) throw new Error("Text is required");
      const k = "a" + crypto.randomUUID().replace(/-/g, "").slice(0, 10);
      const { error } = await sb.from("client_items").insert({ client_id: cap(a.client_id, 60), kind: "activity", key: k, data: { d: today(), t: text + " (via Claude)", _k: k } });
      if (error) throw error; return { added: true };
    },
  },
  {
    name: "add_meeting_transcript",
    description: "File a meeting transcript (for example one read from Wispr Flow) under a client. It appears in Meetings as 'Awaiting transcript' with the text filled in; someone then presses Generate minutes in GoXL OS and approves the result. Nothing is sent or created from it automatically.",
    inputSchema: obj({
      client_id: str("Client id"), title: str("Meeting title"), transcript: str("Full transcript text"),
      type: { type: "string", enum: MEETING_TYPES, description: "Meeting type (default Weekly review)" },
    }, ["client_id", "title", "transcript"]),
    run: async (sb, a) => {
      const cid = cap(a.client_id, 60), transcript = cap(a.transcript, 150000);
      if (transcript.length < 60) throw new Error("Transcript is too short");
      const { data: c, error: e0 } = await sb.from("clients").select("data").eq("id", cid).maybeSingle();
      if (e0) throw e0; if (!c) throw new Error("Client not found or not visible to you");
      const ist = new Date(Date.now() + 5.5 * 3600 * 1000);          // India time, as the app shows it
      const start = String((c.data as any)?.start ?? "");
      const day = /^\d{4}-\d{2}-\d{2}$/.test(start) ? Math.max(1, Math.floor((Date.parse(ist.toISOString().slice(0, 10)) - Date.parse(start)) / 86400000) + 1) : 1;
      const id = "M-" + Date.now().toString(36).slice(-5).toUpperCase();
      const m = {
        id, title: cap(a.title, 200), type: MEETING_TYPES.includes(a.type) ? a.type : "Weekly review", day,
        time: ist.toISOString().slice(11, 16), status: "Awaiting transcript", by: cap((c.data as any)?.pm, 80), minutes: null, transcript, source: "claude",
      };
      const { error } = await sb.from("client_items").insert({ client_id: cid, kind: "meeting", key: id, data: m });
      if (error) throw error; return { created: id, title: m.title, status: m.status };
    },
  },
  {
    name: "set_client_status",
    description: "Change a client's status label.",
    inputSchema: obj({ client_id: str("Client id"), status: str("New status text") }, ["client_id", "status"]),
    run: async (sb, a) => {
      const { data, error } = await sb.from("clients").update({ status: cap(a.status, 40) }).eq("id", cap(a.client_id, 60)).select("id,name,status");
      if (error) throw error; if (!data?.length) throw new Error("Client not found or you can't edit it"); return data[0];
    },
  },
];

async function authed(req: Request): Promise<{ sb: SupabaseClient; auth: string } | Response> {
  const challenge = { "WWW-Authenticate": `Bearer resource_metadata="${SELF}/.well-known/oauth-protected-resource"` };
  const auth = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(auth)) return send({ error: "unauthorized" }, 401, challenge);
  const sb = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return send({ error: "invalid_token" }, 401, challenge);
  const { data: me } = await sb.from("profiles").select("role,status").eq("id", u.user.id).maybeSingle();
  if (!me || me.status !== "Active" || me.role === "Client") return send({ error: "forbidden", message: "Team logins only" }, 403);
  return { sb, auth };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname;
  if (path.endsWith("/.well-known/oauth-protected-resource")) {
    return send({ resource: SELF, authorization_servers: [`${URL_}/auth/v1`], bearer_methods_supported: ["header"] });
  }
  if (req.method !== "POST") return send({ error: "method_not_allowed" }, 405, { Allow: "POST" });

  const a = await authed(req);
  if (a instanceof Response) return a;

  let msg: any;
  try { msg = await req.json(); } catch { return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  if (Array.isArray(msg)) return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batches not supported" } }, 400);
  const id = msg.id ?? null;
  const ok = (result: unknown) => send({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => send({ jsonrpc: "2.0", id, error: { code, message } });

  if (msg.id === undefined) return new Response(null, { status: 202, headers: CORS }); // notifications
  switch (msg.method) {
    case "initialize":
      return ok({ protocolVersion: PROTO, capabilities: { tools: {} }, serverInfo: { name: "goxl-os", version: "1.1.0" },
        instructions: "GoXL OS: clients, tasks and company records. You act as the signed-in person; what you can see or change follows their role. WhatsApp: list_whatsapp_chats shows who is waiting, get_whatsapp_thread reads a conversation, send_whatsapp sends. Draft the reply for the person first and send only what they have approved." });
    case "ping": return ok({});
    case "tools/list":
      return ok({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call": {
      const t = tools.find((x) => x.name === msg.params?.name);
      if (!t) return fail(-32602, "Unknown tool");
      try {
        const out = await t.run(a.sb, msg.params?.arguments ?? {}, { auth: a.auth });
        return ok({ content: [{ type: "text", text: JSON.stringify(out) }] });
      } catch (e) {
        const m = (e as any)?.message ?? String(e);
        return ok({ isError: true, content: [{ type: "text", text: m }] });
      }
    }
    default: return fail(-32601, "Method not found");
  }
});
