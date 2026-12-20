// Server-side Stripe Checkout pricing: amounts come from netlify/lib/pricing.mjs only.
// Stripe is stubbed; no network and no real key.
import test from "node:test";
import assert from "node:assert/strict";
import { serverQuote } from "../netlify/lib/pricing.mjs";

process.env.STRIPE_SECRET_KEY = "sk_test_local_only";
const calls = [];
let mode = "ok";
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url !== "https://api.stripe.com/v1/checkout/sessions") throw new Error("unexpected network " + url);
  const body = new URLSearchParams(String(init.body));
  calls.push({ headers: init.headers, body });
  if (mode === "fail") return new Response('{"error":{"message":"card_declined_stub"}}', { status: 402 });
  let total = 0;
  for (const [k, v] of body) if (k.includes("[price_data][unit_amount]")) total += Number(v);
  return new Response(JSON.stringify({ id: "cs_test_" + calls.length, url: "https://checkout.stripe.com/c/pay/cs_test_" + calls.length, amount_total: mode === "mismatch" ? 3500 : total }), { status: 200 });
};
const { handler } = await import("../netlify/functions/create-checkout-session.mjs");
const call = async (body) => {
  const r = await handler({ httpMethod: "POST", headers: { origin: "https://pathwaydevs.software", host: "pathwaydevs.software" }, body: JSON.stringify(body) });
  return { status: r.statusCode, data: JSON.parse(r.body || "{}") };
};
const lines = (b) => {
  const out = [];
  for (let i = 0; b.has(`line_items[${i}][price_data][unit_amount]`); i++) out.push([b.get(`line_items[${i}][price_data][product_data][name]`), Number(b.get(`line_items[${i}][price_data][unit_amount]`))]);
  return out;
};

test("New Mexico + EIN + reminders + expedite: server total, itemized", async () => {
  const draft = { stateCode: "NM", members: [{ name: "A" }], ein: true, reminders: true, expedited: true, oaPages: 3, total: 3500, due: 3500 };
  const q = serverQuote(draft);
  // 5000 + 9900 + 9900 + 15000 NM expedite + 10000 expedite handling
  assert.equal(q.total, 49800);
  const r = await call({ draft, totalCents: 3500 });
  assert.equal(r.status, 200);
  assert.equal(r.data.totalCents, 49800);
  assert.ok(r.data.checkoutUrl.startsWith("https://checkout.stripe.com/"));
  const b = calls.at(-1).body;
  assert.deepEqual(lines(b), [["New Mexico state filing fee", 5000], ["New Mexico state expedite", 15000], ["Expedite handling", 10000], ["EIN assistance", 9900], ["Reminders (year 1)", 9900]]);
  assert.equal(b.get("metadata[stateCode]"), "NM");
  assert.equal(b.get("metadata[expectedTotalCents]"), "49800");
});

test("New Mexico + several add-ons around $253-$268", async () => {
  const a = serverQuote({ stateCode: "NM", members: [{}], ein: true, reminders: true, website: true });
  assert.equal(a.total, 26800); // 50 + 99 + 99 + 20
  const b = serverQuote({ stateCode: "NM", members: [{}], ein: true, reminders: true, command: true, oaPages: 8 });
  assert.equal(b.total, 26800); // 50 + 99 + 99 + 10 + 5 extra OA pages x $2
  const c = serverQuote({ stateCode: "NM", members: [{}], ein: true, reminders: true, oaPages: 5 });
  assert.equal(c.total, 25200); // 50 + 99 + 99 + 2 extra pages x $2
  const r = await call({ stateCode: "NM", ein: true, reminders: true, website: true });
  assert.equal(r.data.totalCents, 26800);
});

test("Michigan base fee, no add-ons: $50.00", async () => {
  const r = await call({ draft: { stateCode: "MI", members: [{}], oaPages: 3 } });
  assert.equal(r.status, 200);
  assert.equal(r.data.totalCents, 5000);
  assert.deepEqual(lines(calls.at(-1).body), [["Michigan state filing fee", 5000]]);
  assert.equal(calls.at(-1).body.get("mode"), "payment");
});

test("Tennessee fee scales with members, same as the page", () => {
  assert.equal(serverQuote({ stateCode: "TN", members: [{}, {}, {}, {}, {}, {}, {}] }).total, 35000);
});

test("unknown state refused; Stripe failure returns an error and no payment link", async () => {
  const bad = await call({ stateCode: "ZZ" });
  assert.equal(bad.status, 400);
  mode = "fail";
  const orig = console.error; console.error = () => {};
  const f = await call({ stateCode: "MI" });
  mode = "mismatch";
  const m = await call({ stateCode: "MI" });
  console.error = orig; mode = "ok";
  assert.equal(f.status, 502);
  assert.equal(m.status, 502);
  for (const x of [f, m]) {
    assert.equal(x.data.checkoutUrl, undefined);
    assert.ok(!JSON.stringify(x.data).includes("buy.stripe.com"));
  }
});

test("missing STRIPE_SECRET_KEY fails closed", async () => {
  delete process.env.STRIPE_SECRET_KEY;
  const orig = console.error; console.error = () => {};
  const r = await call({ stateCode: "MI" });
  console.error = orig;
  process.env.STRIPE_SECRET_KEY = "sk_test_local_only";
  assert.equal(r.status, 502);
});
