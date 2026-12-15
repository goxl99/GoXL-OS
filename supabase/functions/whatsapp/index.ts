// WhatsApp Business Cloud API for GoXL OS.
//   GET  /webhook  Meta's one-time check when you save the webhook URL (compares the verify token)
//   POST /webhook  Meta delivers incoming messages and delivery receipts here. Every call is checked against the app
//                  secret (X-Hub-Signature-256) before anything is stored. No login: Meta cannot sign in.
//   POST /send     signed-in person with Communication edit access -> sends a text (only within 24h of the person's
//                  last message) or an approved template through the Cloud API
//   POST /status   signed-in person with Communication access -> which secrets are set (never the values)
// Secrets (Supabase Edge Function Secrets, never in the browser): WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
// WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN. Optional: WHATSAPP_API_VERSION, RESEND_API_KEY (alert emails),
// WHATSAPP_ALERT_NUMBERS (your own numbers that get a WhatsApp alert), WHATSAPP_ALERT_TEMPLATE (approved template for
// alerts after 24h, one variable = the sender's name; optional language in WHATSAPP_ALERT_TEMPLATE_LANG, default en).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { cleanIntent, clientReply, decide, dayNumber, intentPrompt, istParts, istToMs, meetingDate, niceWhen, ownerNote, OWNER_TEMPLATES, parseModelJson, type Busy } from "./agent.ts";
import { alertNumbers, clientFor, digits, last10, lowerThan, metaError, parseWebhook, planAlert, planSend, same, signatureOk } from "./lib.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const APP_SECRET = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
const VERIFY = Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "";
const API = `https://graph.facebook.com/${Deno.env.get("WHATSAPP_API_VERSION") ?? "v23.0"}`;
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("NOTIFY_FROM") ?? "GoXL OS <notifications@send.goxl.in>";
const ALERT_TO = alertNumbers(Deno.env.get("WHATSAPP_ALERT_NUMBERS"));
const ALERT_TPL = Deno.env.get("WHATSAPP_ALERT_TEMPLATE") ? { name: Deno.env.get("WHATSAPP_ALERT_TEMPLATE")!, lang: Deno.env.get("WHATSAPP_ALERT_TEMPLATE_LANG") ?? "en" } : null;
const SITE = Deno.env.get("SITE_URL") ?? "https://www.goxl.in/goxlos/";
const ANTHROPIC = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const AGENT_MODEL = Deno.env.get("AI_MODEL_QUICK") ?? "claude-haiku-5-5";
const TEAM_ROLES = ["Super Admin", "Founder / Director", "Project Manager"];

const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const j = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

async function whoami(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(auth)) return null;
  const sb = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return null;
  const { data: p } = await db.from("profiles").select("id,name,role,status").eq("id", u.user.id).maybeSingle();
  return p && p.status === "Active" && p.role !== "Client" ? { p, sb } : null;
}

// ---- incoming ----
async function handleWebhook(req: Request): Promise<Response> {
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const ok = q.get("hub.mode") === "subscribe" && VERIFY && same(q.get("hub.verify_token") ?? "", VERIFY);
    return ok ? new Response(q.get("hub.challenge") ?? "", { status: 200 }) : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("method_not_allowed", { status: 405 });
  const raw = await req.text();
  if (!(await signatureOk(APP_SECRET, raw, req.headers.get("x-hub-signature-256")))) return new Response("unauthorized", { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new Response("bad_request", { status: 400 }); }
  const { messages, statuses } = parseWebhook(body);

  let fresh: { wa_id: string; profile_name: string | null }[] = [];
  if (messages.length) {
    const { data, error } = await db.from("whatsapp_messages")
      .upsert(messages.map((m) => ({ ...m, direction: "in", status: "received" })), { onConflict: "wa_message_id", ignoreDuplicates: true })
      .select("wa_message_id,wa_id,profile_name");
    if (error) { console.error("store failed", error.message); return new Response("retry", { status: 500 }); } // Meta retries later
    fresh = data ?? [];
  }
  for (const s of statuses) {
    await db.from("whatsapp_messages").update({ status: s.status, error: s.error }).eq("wa_message_id", s.wa_message_id).in("status", lowerThan(s.status));
  }
  if (fresh.length) await alertTeam(fresh).catch((e) => console.error("alert failed", String(e)));
  // the agent's own note to you replaces the generic "new message" WhatsApp for the messages it handled
  const handled = fresh.length ? await runAgent(messages.filter((m) => fresh.some((f) => f.wa_message_id === m.wa_message_id))).catch((e) => { console.error("agent failed", String(e)); return new Set<string>(); }) : new Set<string>();
  if (fresh.length) await alertPhones(fresh.filter((f: any) => !handled.has(f.wa_message_id))).catch((e) => console.error("phone alert failed", String(e)));
  return new Response("ok");
}

// Resend allows about 2 requests a second: send the team's copies as one batch and retry politely on 429.
async function sendMails(mails: unknown[]) {
  const post = async (path: string, payload: unknown) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await fetch(`https://api.resend.com${path}`, { method: "POST", headers: { authorization: `Bearer ${RESEND}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
        if (r.ok) return true;
        if (r.status !== 429 && r.status < 500) return false;
        const ra = Number(r.headers.get("retry-after"));
        await new Promise((x) => setTimeout(x, (Number.isFinite(ra) && ra > 0 ? ra * 1000 : 600 * 2 ** attempt) + Math.random() * 400));
      } catch { await new Promise((x) => setTimeout(x, 600 * 2 ** attempt)); }
    }
    return false;
  };
  if (mails.length > 1 && (await post("/emails/batch", mails))) return;
  for (const m of mails) await post("/emails", m);
}

// Email the team that something arrived. Names the person, never the message text.
async function alertTeam(fresh: { wa_id: string; profile_name: string | null }[]) {
  if (!RESEND) return;
  const { data: on } = await db.from("settings").select("data").eq("key", "notify").maybeSingle();
  if (on?.data?.enabled === false) return;
  const { data: ct } = await db.from("settings").select("data").eq("key", "db.contacts").maybeSingle();
  const { data: clients } = await db.from("clients").select("id,name");
  const { data: staff } = await db.from("profiles").select("email").eq("status", "Active").in("role", TEAM_ROLES);
  const to = [...new Set((staff ?? []).map((p) => p.email).filter(Boolean))];
  if (!to.length) return;
  const seen = new Set<string>();
  for (const m of fresh) {
    if (seen.has(m.wa_id)) continue;
    seen.add(m.wa_id);
    const cid = clientFor(m.wa_id, ct?.data?.v);
    const name = (clients ?? []).find((c) => c.id === cid)?.name ?? m.profile_name ?? `+${m.wa_id}`;
    const subject = `[GoXL] New WhatsApp message from ${name}`;
    const html = `<div style="font:15px/1.5 system-ui,sans-serif;color:#1b3a2d"><p><b>New WhatsApp message</b> from ${esc(name)}</p>` +
      `<p><a href="${esc(SITE)}">Open GoXL OS</a> and go to Communication, WhatsApp.</p></div>`;
    await sendMails(to.map((email) => ({ from: FROM, to: [email], subject, html })));
  }
}

// WhatsApp the owner's own number(s) that something arrived. Names the person, never the message text. A message that
// comes from one of those numbers is not alerted (that is you writing to GoXL, and it also opens the 24-hour window).
async function alertPhones(fresh: { wa_id: string; profile_name: string | null }[]) {
  if (!ALERT_TO.length || !TOKEN || !PHONE_ID) return;
  const { data: on } = await db.from("settings").select("data").eq("key", "notify").maybeSingle();
  if (on?.data?.enabled === false) return;
  const { data: ct } = await db.from("settings").select("data").eq("key", "db.contacts").maybeSingle();
  const { data: clients } = await db.from("clients").select("id,name");
  const seen = new Set<string>();
  for (const m of fresh) {
    if (seen.has(m.wa_id) || ALERT_TO.some((n) => last10(n) === last10(m.wa_id))) continue;
    seen.add(m.wa_id);
    const name = (clients ?? []).find((c) => c.id === clientFor(m.wa_id, ct?.data?.v))?.name ?? m.profile_name ?? `+${m.wa_id}`;
    for (const to of ALERT_TO) {
      const { data: last } = await db.from("whatsapp_messages").select("ts").eq("wa_id", to).eq("direction", "in").order("ts", { ascending: false }).limit(1).maybeSingle();
      const plan = planAlert(to, name, last?.ts ?? null, ALERT_TPL);
      if (!plan.ok) { console.error("phone alert skipped", plan.code); continue; }
      const r = await fetch(`${API}/${PHONE_ID}/messages`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(plan.payload) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      const wamid = d?.messages?.[0]?.id;
      if (!r || !r.ok || !wamid) { console.error("phone alert failed", r ? metaError(d) : "unreachable"); continue; }
      await db.from("whatsapp_messages").insert({ wa_id: plan.to, direction: "out", body: plan.stored, kind: plan.kind, wa_message_id: wamid, status: "sent" });
    }
  }
}


// ---- meeting-reschedule agent ----
// Off unless settings row `agent` has { enabled: true } (and AGENT_ENABLED is not "false"). It only ever touches a message
// from a number saved on a client's contact card, about that client's next scheduled meeting. See agent.ts for the gate.
async function sendWa(plan: ReturnType<typeof planSend>): Promise<string | null> {
  if (!plan.ok || !TOKEN || !PHONE_ID) return null;
  const r = await fetch(`${API}/${PHONE_ID}/messages`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(plan.payload) }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  const wamid = d?.messages?.[0]?.id;
  if (!r || !r.ok || !wamid) { console.error("agent send failed", r ? metaError(d) : "unreachable"); return null; }
  await db.from("whatsapp_messages").insert({ wa_id: plan.to, direction: "out", body: plan.stored, kind: plan.kind, wa_message_id: wamid, status: "sent" });
  return wamid;
}

async function tellOwner(kind: "done" | "needs_you", client: string, detail: string) {
  const n = ownerNote(kind, client, detail);
  for (const to of ALERT_TO) {
    const { data: last } = await db.from("whatsapp_messages").select("ts").eq("wa_id", to).eq("direction", "in").order("ts", { ascending: false }).limit(1).maybeSingle();
    let plan = planSend({ to, text: n.text }, last?.ts ?? null);
    if (!plan.ok) plan = planSend({ to, template: OWNER_TEMPLATES[kind], lang: "en", params: n.params }, last?.ts ?? null);
    if (!(await sendWa(plan))) console.error("owner note not sent", kind);
  }
}

async function googleBusy(from: number, to: number): Promise<{ busy: Busy[]; checked: boolean; expected: boolean }> {
  const { data: conns } = await db.from("calendar_connections").select("id,kind,refresh_token").in("kind", ["shared", "team"]);
  if (!conns?.length) return { busy: [], checked: false, expected: false };
  const gid = Deno.env.get("GOOGLE_CLIENT_ID") ?? "1013745005367-atc1et56o1o65fng2hhnpm94dadn358f.apps.googleusercontent.com";
  const busy: Busy[] = []; let ok = 0;
  for (const c of conns) {
    const tr = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: gid, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "", refresh_token: c.refresh_token, grant_type: "refresh_token" }) }).catch(() => null);
    const t = tr ? await tr.json().catch(() => ({})) : {};
    if (!t.access_token) continue;
    const fr = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", { method: "POST", headers: { authorization: `Bearer ${t.access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: [{ id: "primary" }] }) }).catch(() => null);
    const f = fr && fr.ok ? await fr.json().catch(() => null) : null;
    const list = f?.calendars?.primary;
    if (!list || list.errors) continue;   // scope not granted yet, or Google refused: counts as "not checked"
    ok++;
    for (const b of list.busy ?? []) busy.push({ start: Date.parse(b.start), end: Date.parse(b.end), src: "your Google Calendar" });
  }
  return { busy, checked: ok === conns.length, expected: true };
}

async function readIntent(text: string, prompt: { system: string; user: string }) {
  if (!ANTHROPIC) return null;
  const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
    headers: { "x-api-key": ANTHROPIC, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: AGENT_MODEL, max_tokens: 200, system: prompt.system, messages: [{ role: "user", content: prompt.user }] }) }).catch(() => null);
  const d = r && r.ok ? await r.json().catch(() => null) : null;
  return cleanIntent(parseModelJson(d?.content?.[0]?.text ?? ""));
}

async function runAgent(msgs: { wa_message_id: string; wa_id: string; body: string; kind: string; profile_name: string | null }[]): Promise<Set<string>> {
  const handled = new Set<string>();
  if (Deno.env.get("AGENT_ENABLED") === "false") return handled;
  const { data: cfg } = await db.from("settings").select("data").eq("key", "agent").maybeSingle();
  if (cfg?.data?.enabled !== true) return handled;
  const { data: ct } = await db.from("settings").select("data").eq("key", "db.contacts").maybeSingle();
  for (const m of msgs) {
    if (m.kind !== "text" || !m.body.trim() || ALERT_TO.some((n) => last10(n) === last10(m.wa_id))) continue;
    const cid = clientFor(m.wa_id, ct?.data?.v);
    if (!cid) continue;                                            // unknown number: never auto-reply
    const log = async (action: string, detail: Record<string, unknown>, key?: string) =>
      db.from("agent_log").insert({ wa_message_id: m.wa_message_id, wa_id: m.wa_id, client_id: cid, meeting_key: key ?? null, action, detail });
    try {
      const { data: cl } = await db.from("clients").select("id,name,data").eq("id", cid).maybeSingle();
      const start = String(cl?.data?.start ?? "");
      const now = Date.now();
      const { data: rows } = await db.from("client_items").select("client_id,key,data").eq("kind", "meeting");
      const mine = (rows ?? []).filter((r) => r.client_id === cid && r.data?.status === "Scheduled")
        .map((r) => ({ r, at: istToMs(meetingDate(start, r.data.day) ?? "1970-01-01", r.data.time ?? "10:00") }))
        .filter((x) => x.at > now - 3600000).sort((a, b) => a.at - b.at);
      if (!mine.length) { await log("skipped", { why: "no upcoming meeting" }); continue; }
      const next = mine[0];
      const meeting = { key: next.r.key, title: next.r.data.title ?? "Meeting", day: next.r.data.day, time: next.r.data.time ?? "10:00", dur: next.r.data.dur };
      const today = istParts(now).date;
      const intent = await readIntent(m.body, intentPrompt(m.body, meeting, istParts(next.at).date, today));
      if (!intent) { await log("skipped", { why: "AI not configured" }, meeting.key); continue; }
      const win = [istToMs(intent.date ?? today, "00:00"), istToMs(intent.date ?? today, "00:00") + 86400000];
      const g = await googleBusy(win[0], win[1]);
      const busy: Busy[] = [...g.busy];
      const { data: cls } = await db.from("clients").select("id,name,data");
      for (const r of rows ?? []) {
        if (r.data?.status !== "Scheduled" || (r.client_id === cid && r.key === meeting.key)) continue;
        const c = (cls ?? []).find((x) => x.id === r.client_id);
        const d = meetingDate(String(c?.data?.start ?? ""), r.data.day);
        if (!d) continue;
        const s = istToMs(d, r.data.time ?? "10:00");
        busy.push({ start: s, end: s + Math.min(Math.max(Number(r.data.dur) || 60, 15), 480) * 60000, src: `your meeting with ${c?.name ?? "a client"}` });
      }
      const dec = decide(intent, meeting, busy, { now, googleChecked: g.checked, googleExpected: g.expected });
      const name = cl?.name ?? m.profile_name ?? m.wa_id;
      if (dec.act === "ask_owner") {
        await log("asked_owner", { why: dec.why, intent, alternatives: dec.alternatives }, meeting.key);
        const alt = dec.alternatives.length ? ` Free: ${dec.alternatives.map((a) => niceWhen(a.date, a.time)).join(", ")}.` : "";
        await tellOwner("needs_you", name, `${dec.why}.${alt}`);
        handled.add(m.wa_message_id);
        continue;
      }
      const dn = dayNumber(start, dec.date);
      if (!dn) { await log("asked_owner", { why: "date before project start", intent }, meeting.key); await tellOwner("needs_you", name, "New date is before the project start."); handled.add(m.wa_message_id); continue; }
      // claim the message first: if the insert fails (already handled) we do nothing more
      const claim = await log("replied", { why: dec.why, intent, from: { day: meeting.day, time: meeting.time }, to: { day: dn, time: dec.time } }, meeting.key);
      if (claim?.error) continue;
      const sent = await sendWa(planSend({ to: m.wa_id, text: clientReply(String(name).split(" ")[0], meeting.title, dec.date, dec.time) }, new Date().toISOString()));
      if (!sent) { await db.from("agent_log").update({ action: "error", detail: { why: "reply not delivered to Meta" } }).eq("wa_message_id", m.wa_message_id); await tellOwner("needs_you", name, "Reply could not be sent."); handled.add(m.wa_message_id); continue; }
      await db.from("client_items").update({ data: { ...next.r.data, day: dn, time: dec.time } }).eq("client_id", cid).eq("kind", "meeting").eq("key", meeting.key);
      await tellOwner("done", name, `moved "${meeting.title}" to ${niceWhen(dec.date, dec.time)} (${dec.why}).`);
      handled.add(m.wa_message_id);
    } catch (e) {
      console.error("agent error", String(e));
      await db.from("agent_log").insert({ wa_message_id: m.wa_message_id, wa_id: m.wa_id, client_id: cid, action: "error", detail: { why: String(e).slice(0, 200) } });
    }
  }
  return handled;
}

// ---- outgoing ----
async function handleSend(req: Request): Promise<Response> {
  const me = await whoami(req);
  if (!me) return j(req, { message: "Please sign in again." }, 401);
  const { data: can } = await me.sb.rpc("can_write", { page: "communication" });
  if (can !== true) return j(req, { message: "Your role cannot send messages." }, 403);
  if (!TOKEN || !PHONE_ID) return j(req, { code: "not_configured", message: "WhatsApp is not connected yet. The access token and phone number ID are missing in Supabase." }, 503);

  const input = await req.json().catch(() => ({}));
  const to = digits(input?.to);
  const { data: last } = await db.from("whatsapp_messages").select("ts").eq("wa_id", to).eq("direction", "in").order("ts", { ascending: false }).limit(1).maybeSingle();
  const plan = planSend(input, last?.ts ?? null);
  if (!plan.ok) return j(req, { code: plan.code, message: plan.message }, plan.code === "window_closed" ? 409 : 400);

  const r = await fetch(`${API}/${PHONE_ID}/messages`, {
    method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(plan.payload),
  }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  const wamid = d?.messages?.[0]?.id;
  if (!r || !r.ok || !wamid) return j(req, { code: "meta_error", message: r ? metaError(d) : "Could not reach WhatsApp. Try again in a moment." }, 502);
  const row = { wa_id: plan.to, direction: "out", body: plan.stored, kind: plan.kind, wa_message_id: wamid, status: "sent", sent_by: me.p.id };
  await db.from("whatsapp_messages").insert(row);
  return j(req, { ok: true, id: wamid });
}

async function handleStatus(req: Request): Promise<Response> {
  const me = await whoami(req);
  if (!me) return j(req, { message: "Please sign in again." }, 401);
  const { data: can } = await me.sb.rpc("can_read", { page: "communication" });
  if (can !== true) return j(req, { message: "Your role cannot open Communication." }, 403);
  return j(req, { sending: !!(TOKEN && PHONE_ID), receiving: !!(APP_SECRET && VERIFY), webhook: `${URL_}/functions/v1/whatsapp/webhook`,
    missing: [["WHATSAPP_TOKEN", TOKEN], ["WHATSAPP_PHONE_NUMBER_ID", PHONE_ID], ["WHATSAPP_APP_SECRET", APP_SECRET], ["WHATSAPP_VERIFY_TOKEN", VERIFY]].filter((x) => !x[1]).map((x) => x[0]) });
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  const route = new URL(req.url).pathname.replace(/\/+$/, "").split("/").pop();
  try {
    if (route === "webhook") return await handleWebhook(req);
    if (req.method !== "POST") return new Response("method_not_allowed", { status: 405 });
    if (route === "send") return await handleSend(req);
    if (route === "status") return await handleStatus(req);
  } catch (e) {
    console.error("whatsapp error", String(e));
    return route === "webhook" ? new Response("error", { status: 500 }) : j(req, { message: "Something went wrong. Try again." }, 500);
  }
  return new Response("not_found", { status: 404 });
}

Deno.serve(handler);
