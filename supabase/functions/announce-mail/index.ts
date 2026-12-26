// Emails one announcement to every active login (team and clients). Super Admin only, and only once per announcement.
// { id, send: false } returns how many would get it; { id, send: true } sends.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight } from "../_shared/cors.ts";

const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("NOTIFY_FROM") ?? "GoXL OS <notifications@send.goxl.in>";
const SITE = (Deno.env.get("SITE_URL") ?? "https://www.goxl.in/goxlos/").replace(/\/?$/, "/");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function resend(path: string, payload: unknown): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(`https://api.resend.com${path}`, {
      method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }).catch(() => null);
    if (r?.ok) return true;
    if (r && r.status !== 429 && r.status < 500) return false;
    await sleep(700 * 2 ** attempt);
  }
  return false;
}

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await userClient.auth.getUser();
  if (!u?.user) return json(req, { error: "unauthorized" }, 401);
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: me } = await db.from("profiles").select("role,status").eq("id", u.user.id).maybeSingle();
  if (!me || me.role !== "Super Admin" || me.status !== "Active") return json(req, { error: "forbidden" }, 403);

  const b = await req.json().catch(() => ({}));
  const { data: a } = await db.from("announcements").select("*").eq("id", String(b?.id ?? "")).maybeSingle();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  if (!a || a.stopped || (a.ends_on && a.ends_on < today)) return json(req, { error: "not_found", message: "That announcement is not showing" }, 404);
  if (a.emailed_at) return json(req, { error: "already_sent", message: "This one was already emailed" }, 409);
  const { data: people, error } = await db.from("profiles").select("email").eq("status", "Active");
  if (error) return json(req, { error: "failed", message: "Could not read the list of logins" }, 500);
  const to = [...new Set((people ?? []).map((p) => String(p.email ?? "").trim().toLowerCase()).filter(Boolean))];
  if (b?.send !== true) return json(req, { count: to.length });
  if (!RESEND) return json(req, { error: "not_configured", message: "Email is not connected" }, 503);

  // claim it first, so two taps can never send twice
  const { data: claim } = await db.from("announcements").update({ emailed_at: new Date().toISOString() }).eq("id", a.id).is("emailed_at", null).select("id");
  if (!claim?.length) return json(req, { error: "already_sent", message: "This one was already emailed" }, 409);

  const when = `From ${day(a.starts_on)}${a.ends_on ? ` to ${day(a.ends_on)}` : ""}`;
  const html = `<div style="font:15px/1.5 system-ui,sans-serif;color:#1b3a2d"><h2 style="margin:0 0 8px">${esc(a.title)}</h2>` +
    `<p style="white-space:pre-wrap">${esc(a.body)}</p><p style="color:#5b6b62">${esc(when)}</p>` +
    `<p><a href="${esc(SITE + (a.link === "vision/" ? "vision/" : ""))}">${a.link === "vision/" ? "Start building" : "Open GoXL OS"}</a></p></div>`;
  // one message per person, so nobody sees anyone else's address
  let sent = 0;
  for (let i = 0; i < to.length; i += 100) {
    const mails = to.slice(i, i + 100).map((email) => ({ from: FROM, to: [email], subject: `[GoXL] ${a.title}`, html }));
    if (await resend("/emails/batch", mails)) sent += mails.length;
    else for (const m of mails) { if (await resend("/emails", m)) sent++; await sleep(600); }
  }
  await db.from("announcements").update(sent ? { emailed_to: sent } : { emailed_at: null }).eq("id", a.id);
  if (!sent) return json(req, { error: "failed", message: "No email went out. Try again later." }, 502);
  return json(req, { sent, count: to.length });
});
