// Project Lab: a project document (PDF, text, or typed notes) is split into tasks and assigned at once.
// Callers: Tech Members and team leads. They never see the team's workload; the function reads it with the service role.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight } from "../_shared/cors.ts";
import { buildPrompt, parseTasks, SYSTEM } from "./lib.ts";

const ROLES = ["Tech Member", "Super Admin", "Founder / Director", "Project Manager"];
const MODEL = Deno.env.get("AI_MODEL_DEFAULT") ?? "claude-sonnet-5-5";
const HOURLY_LIMIT = 10;
const MAX_TEXT = 200_000;
const MAX_PDF_B64 = 9_000_000; // about 6.5 MB

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const fail = (message: string, status = 400) => json(req, { error: "failed", message }, status);

  const url = Deno.env.get("SUPABASE_URL")!;
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return fail("GoXL Intelligence is not set up", 503);
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await userClient.auth.getUser();
  if (!u?.user) return fail("Sign in again", 401);
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: me } = await db.from("profiles").select("status, client_id, role").eq("id", u.user.id).maybeSingle();
  if (!me || me.status !== "Active" || me.client_id || !ROLES.includes(me.role)) return fail("You cannot use Project Lab", 403);

  let body: any;
  try { body = await req.json(); } catch { return fail("Bad request"); }
  const name = String(body?.name ?? "").trim().slice(0, 120);
  const text = String(body?.text ?? "").trim();
  const pdf = typeof body?.pdf === "string" ? body.pdf : "";
  const fileName = String(body?.file_name ?? "").slice(0, 200);
  if (!name) return fail("Give the project a name");
  if (!text && !pdf) return fail("Add the project document or describe the work");
  if (text.length > MAX_TEXT || pdf.length > MAX_PDF_B64) return fail("That document is too large. Keep it under 6 MB");

  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db.from("ai_usage").select("id", { count: "exact", head: true })
    .eq("user_id", u.user.id).eq("feature", "project_lab").gte("at", since);
  if ((count ?? 0) >= HOURLY_LIMIT) return fail("Too many splits in the last hour. Try again later", 429);

  const { data: roster, error: rErr } = await db.rpc("lab_roster");
  if (rErr) return fail("Could not read the team", 500);
  if (!roster?.length) return fail("No one has skills written down yet. Ask Viraj to add them in Project Lab");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const content: unknown[] = [];
  if (pdf) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf } });
  content.push({ type: "text", text: buildPrompt(roster, name, text, today) });

  const t0 = Date.now();
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(100_000),
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL, max_tokens: 8192, system: SYSTEM, messages: [{ role: "user", content }] }),
  }).catch(() => null);
  const out: any = r ? await r.json().catch(() => ({})) : {};
  const tasks = r?.ok ? parseTasks((out.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("")) : [];
  await db.from("ai_usage").insert({ user_id: u.user.id, feature: "project_lab", model: MODEL, status: tasks.length ? "ok" : "error",
    ms: Date.now() - t0, tokens_in: out?.usage?.input_tokens ?? null, tokens_out: out?.usage?.output_tokens ?? null });
  if (!tasks.length) return fail("No tasks came back. Add more detail and try again", 502);

  const { data: made, error } = await db.rpc("lab_create", { p_user: u.user.id, p_name: name, p_file: fileName, p_tasks: tasks });
  if (error) return fail("Could not save the tasks", 500);
  return json(req, made);
});
