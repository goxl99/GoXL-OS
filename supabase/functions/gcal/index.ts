// Google Calendar sync for GoXL OS.
//   POST /start       signed-in user -> { url } to send them to Google's consent page
//   GET  /callback    Google redirects here; stores the refresh token, then sends the person back to the app
//   POST /status      what the caller has connected (never returns tokens)
//   POST /disconnect  removes the caller's connection and revokes the token at Google
//   POST /sync        called only by the database trigger (shared secret): add/update/remove one meeting's events
// Scope asked of Google: create/change/delete events on calendars the person owns (+ sign-in email). Nothing is read
// except the events this function created itself. Tokens live in calendar_connections, which no app login can read.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "1013745005367-atc1et56o1o65fng2hhnpm94dadn358f.apps.googleusercontent.com";
const GSECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const SITE = (Deno.env.get("SITE_URL") ?? "https://www.goxl.in/goxlos/").replace(/\/?$/, "/");
const REDIRECT = `${URL_}/functions/v1/gcal/callback`;
const SCOPE = "https://www.googleapis.com/auth/calendar.events.owned https://www.googleapis.com/auth/calendar.freebusy openid email";
const TEAM_ADMIN = ["Super Admin", "Founder / Director"];
const TZ = "Asia/Kolkata";

const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const enc = new TextEncoder();
const j = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// state = payload.signature, signed with the Google client secret, valid 15 minutes
async function sign(payload: Record<string, unknown>) {
  const p = b64u(enc.encode(JSON.stringify(payload)));
  const k = await crypto.subtle.importKey("raw", enc.encode(GSECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${p}.${b64u(await crypto.subtle.sign("HMAC", k, enc.encode(p)))}`;
}
async function verify(state: string): Promise<Record<string, any> | null> {
  const [p, s] = state.split(".");
  if (!p || !s || !GSECRET) return null;
  const k = await crypto.subtle.importKey("raw", enc.encode(GSECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const good = b64u(await crypto.subtle.sign("HMAC", k, enc.encode(p)));
  if (good !== s) return null;
  try {
    const o = JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/")));
    return Date.now() - Number(o.t) < 15 * 60 * 1000 ? o : null;
  } catch { return null; }
}

async function whoami(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(auth)) return null;
  const sb = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return null;
  const { data: p } = await db.from("profiles").select("id,name,role,status,client_id").eq("id", u.user.id).maybeSingle();
  return p && p.status === "Active" ? p : null;
}

async function accessToken(conn: { id: string; refresh_token: string }): Promise<string | null> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GID, client_secret: GSECRET, refresh_token: conn.refresh_token, grant_type: "refresh_token" }),
  });
  const d = await r.json().catch(() => ({}));
  if (d.access_token) return d.access_token;
  if (d.error === "invalid_grant") await db.from("calendar_connections").delete().eq("id", conn.id); // revoked or expired
  return null;
}

// ---- meeting -> event ----
const pad = (n: number) => String(n).padStart(2, "0");
function eventBody(m: any, start: string, client: string, forClient: boolean) {
  const base = Date.parse(start + "T00:00:00Z");
  const day = Math.max(1, Math.floor(Number(m.day) || 1));
  const date = new Date(base + (day - 1) * 86400000).toISOString().slice(0, 10);
  const [hh, mm] = String(m.time || "10:00").split(":").map((x) => parseInt(x) || 0);
  const mins = Math.min(Math.max(Number(m.dur) || 60, 15), 480);
  const s = `${date}T${pad(hh)}:${pad(mm)}:00`;
  const endMs = Date.parse(`${date}T${pad(hh)}:${pad(mm)}:00Z`) + mins * 60000;
  const e = new Date(endMs).toISOString().slice(0, 19);
  return {
    summary: forClient ? `GoXL: ${m.title}` : `${m.title} · ${client}`,
    description: `${m.type ?? "Meeting"} with GoXL${forClient ? "" : ` (${client})`}. Added by GoXL OS.`,
    start: { dateTime: s, timeZone: TZ }, end: { dateTime: e, timeZone: TZ },
    source: { title: "GoXL OS", url: SITE },
  };
}

async function putEvent(conn: any, token: string, clientId: string, key: string, body: unknown) {
  const { data: map } = await db.from("calendar_events").select("event_id").eq("connection_id", conn.id).eq("client_id", clientId).eq("key", key).maybeSingle();
  const hdr = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const base = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
  if (map) {
    const r = await fetch(`${base}/${encodeURIComponent(map.event_id)}?sendUpdates=none`, { method: "PATCH", headers: hdr, body: JSON.stringify(body) });
    if (r.ok) return;
    if (r.status !== 404 && r.status !== 410) return;          // transient problem: leave as is
    await db.from("calendar_events").delete().eq("connection_id", conn.id).eq("client_id", clientId).eq("key", key);
  }
  const r = await fetch(`${base}?sendUpdates=none`, { method: "POST", headers: hdr, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (d.id) await db.from("calendar_events").upsert({ connection_id: conn.id, client_id: clientId, key, event_id: d.id });
}

async function removeEvent(conn: any, token: string, clientId: string, key: string) {
  const { data: map } = await db.from("calendar_events").select("event_id").eq("connection_id", conn.id).eq("client_id", clientId).eq("key", key).maybeSingle();
  if (!map) return;
  await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(map.event_id)}?sendUpdates=none`,
    { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
  await db.from("calendar_events").delete().eq("connection_id", conn.id).eq("client_id", clientId).eq("key", key);
}

// which connections should hold this meeting
async function targets(clientId: string, by: string) {
  const { data: all } = await db.from("calendar_connections").select("id,kind,user_id,client_id,refresh_token");
  const rows = all ?? [];
  const names = new Map<string, string>();
  const teamIds = rows.filter((c) => c.kind === "team").map((c) => c.user_id);
  if (teamIds.length) {
    const { data: ps } = await db.from("profiles").select("id,name").in("id", teamIds);
    (ps ?? []).forEach((p) => names.set(p.id, p.name));
  }
  return rows.filter((c) => c.kind === "shared" || (c.kind === "client" && c.client_id === clientId) || (c.kind === "team" && names.get(c.user_id) === by));
}

async function syncMeeting(clientId: string, key: string, op: string, only?: string) {
  const { data: row } = await db.from("client_items").select("data").eq("client_id", clientId).eq("kind", "meeting").eq("key", key).maybeSingle();
  const { data: cl } = await db.from("clients").select("name,data").eq("id", clientId).maybeSingle();
  const m: any = row?.data;
  const gone = op === "delete" || !row || m?.status === "Cancelled";
  if (!gone && m?.status !== "Scheduled") return;               // minutes, drafts and sessions don't touch calendars
  const start = String((cl?.data as any)?.start ?? "");
  if (!gone && !/^\d{4}-\d{2}-\d{2}$/.test(start)) return;
  if (gone) {
    // the meeting is gone, so who it belonged to is unknown: remove from every connection that holds an event for it
    const { data: maps } = await db.from("calendar_events").select("connection_id").eq("client_id", clientId).eq("key", key);
    const ids = (maps ?? []).map((x) => x.connection_id);
    if (!ids.length) return;
    const { data: conns } = await db.from("calendar_connections").select("id,refresh_token").in("id", ids);
    for (const c of conns ?? []) { const t = await accessToken(c); if (t) await removeEvent(c, t, clientId, key); }
    return;
  }
  for (const c of await targets(clientId, String(m.by ?? ""))) {
    if (only && c.id !== only) continue;
    const t = await accessToken(c); if (!t) continue;
    await putEvent(c, t, clientId, key, eventBody(m, start, cl?.name ?? "", c.kind === "client"));
  }
  // a meeting whose owner changed: drop it from team calendars that no longer match
  const keep = new Set((await targets(clientId, String(m.by ?? ""))).map((c) => c.id));
  const { data: maps } = await db.from("calendar_events").select("connection_id").eq("client_id", clientId).eq("key", key);
  const stale = (maps ?? []).map((x) => x.connection_id).filter((id) => !keep.has(id));
  if (stale.length) {
    const { data: conns } = await db.from("calendar_connections").select("id,refresh_token").in("id", stale);
    for (const c of conns ?? []) { const t = await accessToken(c); if (t) await removeEvent(c, t, clientId, key); }
  }
}

async function backfill(connId: string) {
  const { data: conn } = await db.from("calendar_connections").select("id,kind,client_id,user_id").eq("id", connId).maybeSingle();
  if (!conn) return;
  let q = db.from("client_items").select("client_id,key").eq("kind", "meeting").eq("data->>status", "Scheduled").limit(300);
  if (conn.kind === "client") q = q.eq("client_id", conn.client_id);
  const { data: items } = await q;
  for (const it of items ?? []) await syncMeeting(it.client_id, it.key, "upsert", connId);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...corsHeaders(req), "Access-Control-Allow-Methods": "GET, POST, OPTIONS" } });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  const route = path.slice(path.lastIndexOf("/") + 1);
  if (!GSECRET) return j(req, { error: "not_configured", message: "GOOGLE_CLIENT_SECRET is not set" }, 503);

  if (route === "callback" && req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const back = (s: string) => Response.redirect(`${SITE}?calendar=${s}`, 302);
    const st = await verify(q.get("state") ?? "");
    if (!st || q.get("error") || !q.get("code")) return back("cancelled");
    const tr = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: q.get("code")!, client_id: GID, client_secret: GSECRET, redirect_uri: REDIRECT, grant_type: "authorization_code" }),
    });
    const t = await tr.json().catch(() => ({}));
    if (!t.refresh_token) return back("failed");
    let email = "";
    try { email = JSON.parse(atob(String(t.id_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email ?? ""; } catch { /* optional */ }
    // re-check who they are and what they may connect
    const { data: p } = await db.from("profiles").select("id,role,status,client_id").eq("id", st.u).maybeSingle();
    if (!p || p.status !== "Active") return back("failed");
    const kind = st.k as string;
    if (kind === "shared" && !TEAM_ADMIN.includes(p.role)) return back("denied");
    if (kind === "client" && (p.role !== "Client" || !p.client_id)) return back("denied");
    if (kind === "team" && p.role === "Client") return back("denied");
    if (kind === "shared") await db.from("calendar_connections").delete().eq("kind", "shared");
    else await db.from("calendar_connections").delete().eq("user_id", p.id).neq("kind", "shared");
    const { data: ins, error } = await db.from("calendar_connections")
      .insert({ kind, user_id: p.id, client_id: kind === "client" ? p.client_id : null, email, refresh_token: t.refresh_token }).select("id").single();
    if (error || !ins) return back("failed");
    await backfill(ins.id);
    return back("connected");
  }

  if (route === "sync" && req.method === "POST") {
    const { data: ok } = await db.rpc("notify_secret_ok", { s: req.headers.get("x-notify-secret") ?? "" });
    if (ok !== true) return new Response("unauthorized", { status: 401 });
    const b = await req.json().catch(() => ({}));
    if (typeof b.client_id !== "string" || typeof b.key !== "string") return new Response("bad_request", { status: 400 });
    await syncMeeting(b.client_id, b.key, b.op === "delete" ? "delete" : "upsert");
    return new Response("ok");
  }

  const me = await whoami(req);
  if (!me) return j(req, { error: "unauthorized" }, 401);
  if (me.role === "Tech Member") return j(req, { error: "forbidden" }, 403);
  const body = await req.json().catch(() => ({}));

  if (route === "start" && req.method === "POST") {
    const kind = String(body.kind ?? "");
    if (!["shared", "team", "client"].includes(kind)) return j(req, { error: "bad_input" }, 400);
    if (kind === "shared" && !TEAM_ADMIN.includes(me.role)) return j(req, { error: "forbidden", message: "Only a Super Admin or Founder can connect the shared GoXL calendar" }, 403);
    if (kind === "client" && (me.role !== "Client" || !me.client_id)) return j(req, { error: "forbidden" }, 403);
    if (kind === "team" && me.role === "Client") return j(req, { error: "forbidden" }, 403);
    const state = await sign({ u: me.id, k: kind, t: Date.now() });
    const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
      client_id: GID, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state, include_granted_scopes: "true",
    });
    return j(req, { url });
  }

  if (route === "status" && req.method === "POST") {
    const { data: mine } = await db.from("calendar_connections").select("kind,email").eq("user_id", me.id).neq("kind", "shared").maybeSingle();
    let shared: { email: string | null } | null = null;
    if (TEAM_ADMIN.includes(me.role) || me.role === "Project Manager") {
      const { data: s } = await db.from("calendar_connections").select("email").eq("kind", "shared").maybeSingle();
      shared = s ? { email: s.email } : null;
    }
    return j(req, { mine: mine ?? null, shared });
  }

  if (route === "disconnect" && req.method === "POST") {
    const kind = String(body.kind ?? "");
    let q = db.from("calendar_connections").select("id,refresh_token").eq("user_id", me.id);
    if (kind === "shared") { if (!TEAM_ADMIN.includes(me.role)) return j(req, { error: "forbidden" }, 403); q = db.from("calendar_connections").select("id,refresh_token").eq("kind", "shared"); }
    else q = q.neq("kind", "shared");
    const { data: rows } = await q;
    for (const c of rows ?? []) {
      await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: c.refresh_token }) }).catch(() => {});
      await db.from("calendar_connections").delete().eq("id", c.id);
    }
    return j(req, { ok: true });
  }

  return j(req, { error: "not_found" }, 404);
});
