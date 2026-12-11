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
