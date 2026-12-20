// Payment now uses a dynamic Stripe Checkout Session created on the server
// (netlify/lib/stripe.mjs createCheckoutSession) with line items priced from netlify/lib/pricing.mjs.
// The old fixed $35 Stripe Payment Link is no longer used anywhere.
