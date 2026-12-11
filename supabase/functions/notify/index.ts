// Sends the email for one row of notification_queue. Called only by the database trigger (shared secret).
// Client activity goes to the GoXL team; GoXL activity goes to that client's portal logins (only for items the
// client can see). Super Admins get a copy of everything. Emails carry the title and status, never file contents.
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("NOTIFY_FROM") ?? "GoXL OS <notifications@send.goxl.in>";
const SITE = (Deno.env.get("SITE_URL") ?? "https://www.goxl.in/goxlos/");
const TEAM_ROLES = ["Super Admin", "Founder / Director", "Project Manager"];
const KIND: Record<string, string> = { task: "Task", doc: "Document", invoice: "Invoice", meeting: "Meeting" };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method_not_allowed", { status: 405 });
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: okSecret } = await db.rpc("notify_secret_ok", { s: req.headers.get("x-notify-secret") ?? "" });
  if (okSecret !== true) return new Response("unauthorized", { status: 401 });
  const id = Number((await req.json().catch(() => ({})))?.id);
  if (!Number.isInteger(id)) return new Response("bad_request", { status: 400 });
  const finish = async (state: string, detail: string, sent = 0) => {
    await db.from("notification_queue").update({ state, detail: detail.slice(0, 300), sent_to: sent }).eq("id", id);
    return new Response(JSON.stringify({ state }), { headers: { "content-type": "application/json" } });
  };

  const { data: q } = await db.from("notification_queue").select("*").eq("id", id).maybeSingle();
  if (!q || q.state !== "pending") return new Response("ok");
  const { data: on } = await db.from("settings").select("data").eq("key", "notify").maybeSingle();
  if (on?.data?.enabled === false) return finish("skipped", "notifications switched off");
  if (!RESEND) return finish("failed", "RESEND_API_KEY not set");

  const { data: client } = await db.from("clients").select("name,code").eq("id", q.client_id).maybeSingle();
  const { data: actor } = q.actor ? await db.from("profiles").select("name,role").eq("id", q.actor).maybeSingle() : { data: null };
  const byClient = actor?.role === "Client";

  const { data: staff } = await db.from("profiles").select("email,role").eq("status", "Active").in("role", TEAM_ROLES);
  const admins = (staff ?? []).filter((p) => p.role === "Super Admin").map((p) => p.email);
  let to: string[] = [];
  if (byClient) to = (staff ?? []).map((p) => p.email);
  else if (q.client_visible) {
    const { data: cl } = await db.from("profiles").select("email").eq("status", "Active").eq("role", "Client").eq("client_id", q.client_id);
    to = (cl ?? []).map((p) => p.email);
  }
  const recips = [...new Set([...to, ...admins])].filter((e) => e && e !== undefined);
  if (!recips.length) return finish("skipped", "no recipients");

  const what = `${KIND[q.kind] ?? q.kind} ${q.event}`;
  const who = actor?.name ? `${actor.name}${byClient ? " (client)" : ""}` : "GoXL OS";
  const cname = client?.name ?? q.client_id;
  const subject = `[GoXL] ${cname}: ${what}`;
  const html = `<div style="font:15px/1.5 system-ui,sans-serif;color:#1b3a2d"><p><b>${esc(what)}</b> for ${esc(cname)}</p>` +
    `<p>${esc(q.title)}${q.status ? ` &middot; status: ${esc(q.status)}` : ""}</p><p>By ${esc(who)}</p>` +
    `<p><a href="${esc(SITE)}">Open GoXL OS</a></p></div>`;

  // one message per recipient so addresses are never shared
  let sent = 0, err = "";
  for (const email of recips) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [email], subject, html }),
    });
    if (r.ok) sent++; else err = `resend ${r.status}`;
  }
  return finish(sent ? "sent" : "failed", err || "ok", sent);
});
