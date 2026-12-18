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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Resend allows about 2 requests a second. A burst of activity (an Excel import, a bulk status change) starts many of these
// functions at once, so a 429 is normal: wait and try again (honouring Retry-After) instead of giving up and losing the email.
async function postResend(path: string, payload: unknown): Promise<{ ok: boolean; status: number }> {
  let status = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const r = await fetch(`https://api.resend.com${path}`, {
        method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      status = r.status;
      if (r.ok) return { ok: true, status };
      if (status !== 429 && status < 500) return { ok: false, status };
      const ra = Number(r.headers.get("retry-after"));
      await sleep((Number.isFinite(ra) && ra > 0 ? ra * 1000 : 600 * 2 ** attempt) + Math.random() * 400);
    } catch {
      status = 0;
      await sleep(600 * 2 ** attempt);
    }
  }
  return { ok: false, status };
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// Plain-language subject and first line for each kind of event. `what` goes in the subject, `lead` heads the email.
function describe(q: any, byClient: boolean, actorName?: string) {
  const item = `${KIND[q.kind] ?? q.kind}`;
  const t = q.title ? `"${q.title}"` : item.toLowerCase();
  const by = byClient ? "The client" : "GoXL";
  const open = "Open GoXL OS";
  if (q.kind === "doc") {
    if (q.event === "review") {
      if (q.status === "Pending") return { what: `please review ${q.title ?? "a document"}`, lead: `${by} asked you to review and approve ${t}`, cta: "Review and approve" };
      if (q.status === "Approved") return { what: `document approved`, lead: `${by} approved ${t}`, cta: open };
      return { what: `changes requested`, lead: `${by} asked for changes on ${t}`, cta: open };
    }
    if (q.event === "check") {
      if (q.status === "Reviewed") return { what: `document approved by GoXL`, lead: `GoXL checked and approved ${t}`, cta: open };
      return { what: `GoXL commented on a document`, lead: `GoXL has a comment on ${t}`, cta: "See the comment" };
    }
    if (q.event === "shared") return { what: `new document shared`, lead: `GoXL shared ${t} with you`, cta: "Open your documents" };
    if (q.event === "created") return { what: byClient ? `document uploaded` : `new document`, lead: byClient ? `${by} uploaded ${t}` : `GoXL added ${t}`, cta: open };
  }
  if (q.kind === "task") {
    if (q.event === "check") {
      if (q.status === "Reviewed") return { what: `file approved by GoXL`, lead: `GoXL checked and approved ${t}`, cta: open };
      return { what: `GoXL commented on a file`, lead: `GoXL has a comment on ${t}`, cta: "See the comment" };
    }
    if (q.event === "edited") return { what: `task updated`, lead: `${byClient ? "The client" : "GoXL"} updated the task ${t}`, cta: open };
    if (q.event === "updated") return { what: `task updated`, lead: `${by} updated the task ${t}${q.status ? ` (status: ${q.status})` : ""}`, cta: open };
    if (q.event === "created") return { what: `new task`, lead: `${by} added the task ${t}`, cta: open };
  }
  return { what: `${item} ${q.event}`, lead: `${item} ${q.event}: ${q.title ?? ""}${q.status ? ` (status: ${q.status})` : ""}`, cta: open };
}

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

  const who = actor?.name ? `${actor.name}${byClient ? " (client)" : ""}` : "GoXL OS";
  const cname = client?.name ?? q.client_id;
  const { what, lead, cta } = describe(q, byClient, actor?.name);
  const subject = `[GoXL] ${cname}: ${what}`;
  const note = q.msg ? `<p style="margin:10px 0;padding:8px 12px;border-left:3px solid #1f6f4a;background:#f3f8f5;white-space:pre-wrap">${esc(q.msg)}</p>` : "";
  const html = `<div style="font:15px/1.5 system-ui,sans-serif;color:#1b3a2d"><p><b>${esc(lead)}</b></p>` +
    `<p>${esc(cname)} &middot; ${esc(q.title)}</p>${note}<p>By ${esc(who)}</p>` +
    `<p><a href="${esc(SITE)}">${esc(cta)}</a></p></div>`;

  // One message per recipient so addresses are never shared. They go out as one batch request (one call to Resend, not
  // one per person); if the batch is refused, for example because one address is invalid, each person is tried alone.
  const mails = recips.map((email) => ({ from: FROM, to: [email], subject, html }));
  let sent = 0, err = "";
  const batch = mails.length > 1 ? await postResend("/emails/batch", mails) : { ok: false, status: 0 };
  if (batch.ok) sent = mails.length;
  else {
    for (const m of mails) {
      const r = await postResend("/emails", m);
      if (r.ok) sent++; else err = `resend ${r.status}`;
    }
  }
  return finish(sent ? "sent" : "failed", err || "ok", sent);
});
