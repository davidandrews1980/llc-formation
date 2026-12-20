// Verifies a Stripe Checkout Session before the frontend displays a "payment went through" banner.
// Fails closed ({ paid: false }) whenever session_id is missing, invalid, or Stripe cannot confirm paid status.

const SESSION_RE = /^cs_(?:test|live)_[A-Za-z0-9]+$/;

export async function handler(event) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  };
  if (event.httpMethod !== "GET") {
    return { statusCode: 405, headers, body: JSON.stringify({ paid: false, error: "Method not allowed" }) };
  }
  const sessionId = (event.queryStringParameters?.session_id || "").trim();
  if (!SESSION_RE.test(sessionId)) {
    return { statusCode: 400, headers, body: JSON.stringify({ paid: false, error: "Invalid session_id" }) };
  }
  const key = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!key || !key.startsWith("sk_")) {
    return { statusCode: 503, headers, body: JSON.stringify({ paid: false, error: "Payment verification unavailable" }) };
  }
  try {
    const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { statusCode: 200, headers, body: JSON.stringify({ paid: false }) };
    }
    const session = await res.json();
    const paid = session?.payment_status === "paid";
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ paid, payment_status: session?.payment_status || "unpaid" }),
    };
  } catch {
    return { statusCode: 502, headers, body: JSON.stringify({ paid: false, error: "Verification request failed" }) };
  }
}
