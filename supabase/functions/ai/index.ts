// GoXL Intelligence: server-side proxy to Claude. The API key lives only in the function's secrets.
// Called by the app with the signed-in user's JWT. Staff only; clients never reach this.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, preflight } from "../_shared/cors.ts";

const MODELS: Record<string, string> = {
  quick: Deno.env.get("AI_MODEL_QUICK") ?? "claude-haiku-5-5",
  default: Deno.env.get("AI_MODEL_DEFAULT") ?? "claude-sonnet-5-5",
  complex: Deno.env.get("AI_MODEL_COMPLEX") ?? "claude-opus-5-5",
};
const HOURLY_LIMIT = Number(Deno.env.get("AI_HOURLY_LIMIT") ?? "120");
const MAX_PROMPT_CHARS = 400_000;
const MAX_IMAGES = 4;
const MAX_IMAGE_B64 = 7_000_000; // about 5 MB of image
const MAX_DOCS = 2;
const MAX_DOC_B64 = 9_000_000; // about 6.5 MB of PDF
const MEDIA = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json(req, { error: "not_configured", message: "ANTHROPIC_API_KEY is not set" }, 503);

  // 1. Who is calling?
  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data: u, error: uErr } = await userClient.auth.getUser();
  if (uErr || !u?.user) return json(req, { error: "unauthorized" }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: profile } = await admin.from("profiles").select("status, client_id, role").eq("id", u.user.id).maybeSingle();
  if (!profile || profile.status !== "Active" || profile.client_id || profile.role === "Tech Member") return json(req, { error: "forbidden" }, 403);

  // 2. Validate the request.
  let body: any;
  try { body = await req.json(); } catch { return json(req, { error: "bad_request" }, 400); }
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  if (!prompt || prompt.length > MAX_PROMPT_CHARS) return json(req, { error: "bad_prompt" }, 400);
  const tier = ["quick", "default", "complex"].includes(body?.tier) ? body.tier : "default";
  const feature = typeof body?.feature === "string" ? body.feature.slice(0, 40) : "other";
  const wantJson = body?.json === true;
  const maxTokens = Math.min(Math.max(Number(body?.max_tokens) || 4096, 256), 8192);
  const images = Array.isArray(body?.images) ? body.images : [];
  if (images.length > MAX_IMAGES) return json(req, { error: "too_many_images" }, 400);
  for (const im of images) {
    if (!MEDIA.has(im?.media_type) || typeof im?.data !== "string" || im.data.length > MAX_IMAGE_B64) {
      return json(req, { error: "bad_image" }, 400);
    }
  }

  const docs = Array.isArray(body?.documents) ? body.documents : [];
  if (docs.length > MAX_DOCS) return json(req, { error: "too_many_documents" }, 400);
  for (const d of docs) {
    if (d?.media_type !== "application/pdf" || typeof d?.data !== "string" || d.data.length > MAX_DOC_B64) {
      return json(req, { error: "bad_document" }, 400);
    }
  }

  // 3. Feature switch (Integrations > AI plugin) and rate limit.
  const { data: ai } = await admin.from("settings").select("data").eq("key", "ai").maybeSingle();
  if (ai?.data?.features && ai.data.features[feature] === false) return json(req, { error: "feature_off" }, 403);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin.from("ai_usage").select("id", { count: "exact", head: true })
    .eq("user_id", u.user.id).gte("at", since);
  if ((count ?? 0) >= HOURLY_LIMIT) return json(req, { error: "rate_limited", code: "rate_limited" }, 429);

  // 4. Call Claude.
  const model = MODELS[tier];
  const t0 = Date.now();
  const content: unknown[] = images.map((im: any) => ({
    type: "image", source: { type: "base64", media_type: im.media_type, data: im.data },
  }));
  for (const d of docs) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: d.data } });
  content.push({ type: "text", text: prompt });
  const system = typeof body?.system === "string" ? body.system.slice(0, 20_000) : undefined;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 100_000);
  let status = "ok", tokensIn: number | null = null, tokensOut: number | null = null;
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content }] }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) {
      status = "error";
      await log();
      const code = r.status === 429 ? 429 : 502;
      return json(req, { error: "upstream", code: r.status === 429 ? "rate_limited" : "upstream", message: out?.error?.message ?? "Claude request failed" }, code);
    }
    tokensIn = out?.usage?.input_tokens ?? null;
    tokensOut = out?.usage?.output_tokens ?? null;
    const text: string = (out.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    if (wantJson) {
      try {
        const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
        await log();
        return json(req, { json: parsed, text });
      } catch {
        status = "bad_json";
        await log();
        return json(req, { error: "bad_json", code: "bad_json", message: "Claude did not return valid JSON" }, 502);
      }
    }
    await log();
    return json(req, { text });
  } catch (e) {
    status = "error";
    await log();
    const aborted = (e as Error)?.name === "AbortError";
    return json(req, { error: aborted ? "timeout" : "upstream", message: aborted ? "Claude took too long" : "Claude request failed" }, 504);
  } finally {
    clearTimeout(timer);
  }

  async function log() {
    await admin.from("ai_usage").insert({
      user_id: u.user!.id, feature, model, status, ms: Date.now() - t0, tokens_in: tokensIn, tokens_out: tokensOut,
    });
  }
});
