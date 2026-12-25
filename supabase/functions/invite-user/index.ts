// Creates team logins and client-portal logins. Super Admin only.
// Never returns or stores a password: invitations use Supabase's email link; temporary passwords
// are set once and the person is forced to change them at first sign-in.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight } from "../_shared/cors.ts";

const ROLES = ["Super Admin", "Founder / Director", "Project Manager", "Team Member", "Finance", "External Collaborator", "Client", "Tech Member"];
const PAGES = ["overview","tasks","calendar","support","crm","proposals","contracts","clients","projects","meetings","preport",
  "accdash","invoices","payments","expenses","bills","team","users","reports","documents","communication","integrations","settings"];
const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://www.goxl.in/goxlos/").replace(/\/?$/, "/");

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await userClient.auth.getUser();
  if (!u?.user) return json(req, { error: "unauthorized" }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: me } = await admin.from("profiles").select("role,status").eq("id", u.user.id).maybeSingle();
  if (!me || me.role !== "Super Admin" || me.status !== "Active") return json(req, { error: "forbidden" }, 403);

  let b: any;
  try { b = await req.json(); } catch { return json(req, { error: "bad_request" }, 400); }
  const email = String(b?.email ?? "").trim().toLowerCase();
  const name = String(b?.name ?? "").trim().slice(0, 120);
  const role = String(b?.role ?? "");
  const mode = b?.mode === "temp" ? "temp" : "invite";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) return json(req, { error: "bad_input", message: "Enter a name and a valid email" }, 400);
  if (!ROLES.includes(role)) return json(req, { error: "bad_input", message: "Unknown role" }, 400);

  let clientId: string | null = null;
  let access: Record<string, string> = {};
  if (role === "Client") {
    clientId = String(b?.client_id ?? "");
    const { data: c } = await admin.from("clients").select("id").eq("id", clientId).maybeSingle();
    if (!c) return json(req, { error: "bad_input", message: "Unknown client" }, 400);
  } else {
    for (const [k, v] of Object.entries(b?.access ?? {})) {
      if (PAGES.includes(k) && (v === "view" || v === "edit")) access[k] = v as string;
    }
  }

  let password = "";
  if (mode === "temp") {
    password = String(b?.password ?? "");
    if (password.length < 10 || password.toLowerCase().includes(email.split("@")[0])) {
      return json(req, { error: "bad_input", message: "Temporary password needs 10+ characters and must not contain the email name" }, 400);
    }
  }

  const { data: dup } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();   // emails are stored lower-case; ilike would treat _ and % as wildcards
  if (dup) return json(req, { error: "exists", message: "That email already has a login" }, 409);

  let userId: string | undefined;
  if (mode === "invite") {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { name }, redirectTo: SITE_URL });
    if (error) return json(req, { error: "auth", message: error.message }, 400);
    userId = data.user?.id;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
    if (error) return json(req, { error: "auth", message: error.message }, 400);
    userId = data.user?.id;
  }
  if (!userId) return json(req, { error: "auth", message: "Could not create the login" }, 500);

  const { error: pErr } = await admin.from("profiles").insert({
    id: userId, email, name, role, access, client_id: clientId,
    client_role: role === "Client" ? String(b?.client_role ?? "Founder").slice(0, 40) : null,
    status: mode === "invite" ? "Invited" : "Active",
    must_change_password: mode === "temp",
  });
  if (pErr) {
    await admin.auth.admin.deleteUser(userId); // no orphan logins
    return json(req, { error: "db", message: pErr.message }, 500);
  }
  return json(req, { id: userId, email, status: mode === "invite" ? "Invited" : "Active" });
});
