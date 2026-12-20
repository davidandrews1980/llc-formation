// Quote-only Stripe Checkout Session for Pathway Formation.
// Prices come ONLY from the server price table (netlify/lib/pricing.mjs); any amount the browser sends is ignored.
// Does not save an order and does not send email. The live submit flow goes through the desk function,
// which saves the order, emails it, and creates the same kind of session.

import { serverQuote } from "../lib/pricing.mjs";
import { createCheckoutSession } from "../lib/stripe.mjs";

const ALLOWED_ORIGINS = new Set(["https://pathwaydevs.software", "https://www.pathwaydevs.software"]);

function header(event, name) {
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(event.headers || {})) if (k.toLowerCase() === want) return v;
  return "";
}

function originAllowed(event) {
  const origin = header(event, "origin");
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try { return new URL(origin).host === header(event, "host"); } catch { return false; }
}

function json(statusCode, data, origin) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["access-control-allow-origin"] = origin;
  return { statusCode, headers, body: JSON.stringify(data) };
}

export async function handler(event) {
  const origin = header(event, "origin");
  if (!originAllowed(event)) return json(403, { ok: false, error: "origin not allowed" }, "");
  if (event.httpMethod === "OPTIONS") return json(204, {}, origin);
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "POST only" }, origin);
  let body = {};
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
    body = JSON.parse(raw || "{}") || {};
  } catch { body = {}; }
  const draft = body.draft && typeof body.draft === "object" ? body.draft : body;
  const quote = serverQuote({ ...draft, stateCode: body.stateCode || draft.stateCode });
  if (!quote) return json(400, { ok: false, error: "pick a supported state" }, origin);
  try {
    const sess = await createCheckoutSession({
      order: { id: "", llcName: String(body.llcName || draft.llcName || "").slice(0, 160), email: String(body.email || "").slice(0, 254) },
      quote,
    });
    return json(200, { ok: true, checkoutUrl: sess.url, sessionId: sess.id, totalCents: quote.total, items: quote.items }, origin);
  } catch (err) {
    console.error("create-checkout-session failed: " + String((err && err.message) || err).slice(0, 200));
    return json(502, { ok: false, error: "The secure payment page could not be opened. Please try again in a minute." }, origin);
  }
}
