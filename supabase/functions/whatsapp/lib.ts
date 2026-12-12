// Pure helpers for the whatsapp function (no Deno or network), so they can be unit-tested with plain Node.

export const WINDOW_MS = 24 * 60 * 60 * 1000;
const enc = new TextEncoder();

export const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
/** Numbers are compared on their last 10 digits so +91 98765 43210, 09876543210 and 919876543210 all match. */
export const last10 = (s: unknown) => digits(s).slice(-10);

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Constant-time string compare. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Meta signs every webhook call: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). */
export async function signatureOk(secret: string, raw: string, header: string | null): Promise<boolean> {
  if (!secret || !header || !header.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return same(hex(await crypto.subtle.sign("HMAC", k, enc.encode(raw))), header.slice(7).toLowerCase());
}

/** What to store for an incoming message of any type. Media is not downloaded: only a label (and caption) is kept. */
export function textOf(m: any): string {
  const t = m?.type;
  const cap = (x: any) => (x?.caption ? ` ${x.caption}` : "");
  switch (t) {
    case "text": return String(m.text?.body ?? "");
    case "button": return String(m.button?.text ?? "");
    case "interactive": return String(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "[Reply]");
    case "image": return `[Photo]${cap(m.image)}`;
    case "video": return `[Video]${cap(m.video)}`;
    case "audio": return "[Voice or audio message]";
    case "document": return `[Document: ${m.document?.filename ?? "file"}]${cap(m.document)}`;
    case "sticker": return "[Sticker]";
    case "location": return `[Location${m.location?.name ? ": " + m.location.name : ""}]`;
    case "contacts": return "[Contact card]";
    case "reaction": return m.reaction?.emoji ? `[Reacted ${m.reaction.emoji}]` : "[Reaction]";
    default: return "[Unsupported message type]";
  }
}

export interface Incoming { wa_message_id: string; wa_id: string; body: string; kind: string; profile_name: string | null; ts: string }
export interface StatusUpdate { wa_message_id: string; status: "sent" | "delivered" | "read" | "failed"; error: string | null }

/** Flattens Meta's nested webhook body into rows to store and status changes to apply. */
export function parseWebhook(body: any): { messages: Incoming[]; statuses: StatusUpdate[] } {
  const messages: Incoming[] = [], statuses: StatusUpdate[] = [];
  for (const e of body?.entry ?? []) for (const ch of e?.changes ?? []) {
    const v = ch?.value ?? {};
    for (const m of v.messages ?? []) {
      const wa = digits(m.from);
      if (!m.id || wa.length < 7 || wa.length > 15) continue;
      const secs = Number(m.timestamp);
      messages.push({
        wa_message_id: String(m.id), wa_id: wa, body: textOf(m).slice(0, 4096), kind: String(m.type ?? "text").slice(0, 20),
        profile_name: (v.contacts ?? []).find((c: any) => digits(c.wa_id) === wa)?.profile?.name ?? null,
        ts: new Date(Number.isFinite(secs) && secs > 0 ? secs * 1000 : Date.now()).toISOString(),
      });
    }
    for (const s of v.statuses ?? []) {
      if (!s.id || !["sent", "delivered", "read", "failed"].includes(s.status)) continue;
      statuses.push({ wa_message_id: String(s.id), status: s.status, error: s.errors?.[0] ? String(s.errors[0].title ?? s.errors[0].message ?? "failed").slice(0, 300) : null });
    }
  }
  return { messages, statuses };
}

export const RANK: Record<string, number> = { received: 0, sent: 1, delivered: 2, read: 3 };
/** A late "delivered" must never undo a "read". "failed" always wins. */
export const lowerThan = (status: string) => status === "failed" ? Object.keys(RANK) : Object.keys(RANK).filter((s) => RANK[s] < RANK[status]);

export type SendPlan =
  | { ok: true; to: string; payload: Record<string, unknown>; stored: string; kind: "text" | "template" }
  | { ok: false; code: string; message: string };

/** Validates a send request and builds the Cloud API payload. `lastInbound` is the ISO time of the person's last message. */
export function planSend(input: any, lastInbound: string | null, now = Date.now()): SendPlan {
  const to = digits(input?.to);
  if (to.length < 7 || to.length > 15) return { ok: false, code: "bad_number", message: "Enter the WhatsApp number with country code, for example +91 98765 43210." };
  if (input?.template) {
    const name = String(input.template);
    if (!/^[a-z0-9_]{1,200}$/.test(name)) return { ok: false, code: "bad_template", message: "Template names use lowercase letters, numbers and underscores." };
    const lang = String(input.lang || "en");
    if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(lang)) return { ok: false, code: "bad_lang", message: "Use a language code such as en or en_US." };
    const raw = Array.isArray(input.params) ? input.params : [];
    if (raw.length > 10) return { ok: false, code: "bad_params", message: "A template can have at most 10 variables here." };
    const params = raw.map((p: unknown) => String(p ?? "").replace(/\s+/g, " ").trim().slice(0, 1024));
    if (params.some((p: string) => !p)) return { ok: false, code: "bad_params", message: "Every template variable needs a value." };
    return {
      ok: true, to, kind: "template",
      payload: { messaging_product: "whatsapp", recipient_type: "individual", to, type: "template",
        template: { name, language: { code: lang }, ...(params.length ? { components: [{ type: "body", parameters: params.map((text: string) => ({ type: "text", text })) }] } : {}) } },
      stored: `[Template ${name}]${params.length ? " " + params.join(" · ") : ""}`.slice(0, 4096),
    };
  }
  const text = String(input?.text ?? "").trim();
  if (!text) return { ok: false, code: "empty", message: "Write a message first." };
  if (text.length > 4096) return { ok: false, code: "too_long", message: "WhatsApp messages can be at most 4096 characters." };
  const t = lastInbound ? Date.parse(lastInbound) : NaN;
  if (!Number.isFinite(t) || now - t > WINDOW_MS) {
    return { ok: false, code: "window_closed", message: "This person has not written to you in the last 24 hours, so WhatsApp only allows an approved template message. Use a template instead." };
  }
  return { ok: true, to, kind: "text", stored: text,
    payload: { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: text } } };
}

/** Which client (if any) a number belongs to, from the Contacts settings blob { c: { [clientId]: { phone } } }. */
export function clientFor(waId: string, contacts: any): string | null {
  const want = last10(waId);
  if (want.length < 7) return null;
  for (const [id, k] of Object.entries<any>(contacts?.c ?? {})) if (last10(k?.phone) === want) return id;
  return null;
}

/** Friendly message for the errors Meta returns most often. */
export function metaError(d: any): string {
  const e = d?.error ?? {};
  const code = Number(e.code);
  if (code === 190) return "WhatsApp access token has expired or is invalid. Add a new token in Supabase.";
  if (code === 131047) return "More than 24 hours since this person last wrote. Use a template message.";
  if (code === 131030) return "This number is not on the allowed list for the test phone number. Add it in the Meta dashboard.";
  if (code === 132001) return "That template does not exist or is not approved in this language.";
  if (code === 131026) return "The message could not be delivered. The number may not be on WhatsApp.";
  const msg = String(e.error_user_msg || e.message || "WhatsApp did not accept the message.").slice(0, 300);
  return Number.isFinite(code) ? `${msg} (Meta code ${code}${e.error_subcode ? "/" + e.error_subcode : ""})` : msg;
}

/** WHATSAPP_ALERT_NUMBERS: numbers (commas, spaces or new lines between them) that get an alert on WhatsApp.
 *  A bare 10-digit number is taken as Indian and gets 91 in front. Invalid or repeated entries are dropped. */
export function alertNumbers(raw: unknown): string[] {
  const out: string[] = [];
  for (const part of String(raw ?? "").split(/[,;\n]+/)) {
    let d = digits(part);
    if (d.length === 10) d = "91" + d;
    if (d.length >= 7 && d.length <= 15 && !out.some((x) => last10(x) === last10(d))) out.push(d);
  }
  return out;
}

/** The alert for one number. Free text works only inside 24h of that number's last message to GoXL; after that it
 *  needs the approved template (one variable: the sender's name). With neither, the alert cannot go out. */
export function planAlert(to: string, name: string, lastInbound: string | null, template: { name: string; lang: string } | null, now = Date.now()): SendPlan {
  const who = String(name || "someone").replace(/\s+/g, " ").trim().slice(0, 80) || "someone";
  const text = planSend({ to, text: `New WhatsApp message from ${who}. Open GoXL OS, Communication, WhatsApp.` }, lastInbound, now);
  if (text.ok || !template) return text;
  return planSend({ to, template: template.name, lang: template.lang, params: [who] }, lastInbound, now);
}
