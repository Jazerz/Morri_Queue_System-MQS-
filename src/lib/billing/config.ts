import "server-only";
import type { Paid, Prices } from "./plans";
export function demoMode() {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.MQS_BILLING_DEMO_MODE === "true"
  );
}
export function origin() {
  try {
    const u = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
    return u.protocol === "https:" ||
      (u.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(u.hostname))
      ? u.origin
      : null;
  } catch {
    return null;
  }
}
export function registrationEnabled() {
  return (
    process.env.MQS_BILLING_DEMO_MODE !== "true" &&
    [process.env.MQS_TERMS_URL, process.env.MQS_PRIVACY_URL].every((s) =>
      s?.startsWith("https://"),
    ) &&
    process.env.MQS_PUBLIC_REGISTRATION_ENABLED === "true" &&
    !!(
      origin() &&
      process.env.SUPABASE_SECRET_KEY &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    )
  );
}
export function sandbox() {
  const key = process.env.STRIPE_SECRET_KEY;
  return process.env.MQS_BILLING_ENABLED === "true" &&
    process.env.MQS_BILLING_DEMO_MODE !== "true" &&
    key &&
    /^(rk|sk)_test_[a-zA-Z0-9]+$/.test(key) &&
    process.env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_") &&
    process.env.SUPABASE_SECRET_KEY &&
    origin()
    ? key
    : null;
}
export function offer(plan: Paid) {
  const label = plan.toUpperCase(),
    prefix = "STRIPE_" + label + "_";
  const product = process.env[prefix + "PRODUCT_ID"],
    card = process.env[prefix + "RECURRING_PRICE_ID"],
    promptpay = process.env[prefix + "ONETIME_PRICE_ID"];
  const raw = process.env["MQS_" + label + "_SATANG"] ?? "";
  if (
    !/^[1-9]\d{0,7}$/.test(raw) ||
    !product?.match(/^prod_\w+$/) ||
    !card?.match(/^price_\w+$/) ||
    !promptpay?.match(/^price_\w+$/) ||
    card === promptpay
  )
    return null;
  return { product, card, promptpay, amount: Number(raw) };
}
export function prices(): Prices {
  return {
    monthly: offer("monthly")?.amount ?? null,
    yearly: offer("yearly")?.amount ?? null,
    max_monthly: offer("max_monthly")?.amount ?? null,
    max_yearly: offer("max_yearly")?.amount ?? null,
  };
}
