import "server-only";
import Stripe from "stripe";
import { sandbox, offer } from "./config";
import { monthly, type Paid, type Method } from "./plans";
export function stripeClient() {
  const key = sandbox();
  if (!key) throw new Error("BILLING_DISABLED");
  return new Stripe(key, { maxNetworkRetries: 2, timeout: 12000 });
}
export function validatePrice(price: Stripe.Price, plan: Paid, method: Method) {
  const config = offer(plan);
  if (
    !config ||
    price.livemode ||
    !price.active ||
    price.product !== config.product ||
    price.id !== config[method] ||
    price.currency !== "thb" ||
    price.unit_amount !== config.amount ||
    price.billing_scheme !== "per_unit" ||
    price.transform_quantity ||
    (method === "card"
      ? price.recurring?.interval !== (monthly(plan) ? "month" : "year") ||
        price.recurring.interval_count !== 1 ||
        price.recurring.usage_type !== "licensed"
      : price.type !== "one_time")
  )
    throw new Error("PRICE_MISMATCH");
  return config.amount;
}
export type Order = {
  id: string;
  provider_id: string | null;
  customer_id: string;
  plan: Paid;
  method: Method;
  price_id: string;
  amount: number;
  workspace_id: string;
  status: "pending" | "paid" | "failed" | "expired";
  created_at: string;
};
export function tags(o: Order) {
  return {
    mqs_order: o.id,
    workspace: o.workspace_id,
    plan: o.plan,
    price: o.price_id,
  };
}
