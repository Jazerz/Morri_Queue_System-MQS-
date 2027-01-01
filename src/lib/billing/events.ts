import "server-only";
import type Stripe from "stripe";
import { supabaseAuthAdmin } from "@/lib/supabase/admin";
import { tags, type Order } from "./stripe";
const iso = (v: number) => new Date(v * 1000).toISOString();
const id = (v: string | { id: string } | null | undefined) =>
  typeof v === "string" ? v : v?.id;
function verify(valid: unknown): asserts valid {
  if (!valid) throw new Error("BILLING_MISMATCH");
}
export function validateMetadata(
  o: Order,
  meta: Stripe.Metadata | null,
  customer?: string,
) {
  verify(
    customer === o.customer_id &&
      Object.entries(tags(o)).every(([key, value]) => meta?.[key] === value),
  );
}
export function validateInvoice(
  o: Order,
  invoice: Stripe.Invoice,
  paid: boolean,
) {
  const line = invoice.lines.data[0];
  verify(
    !invoice.livemode &&
      o.method === "card" &&
      id(invoice.customer) === o.customer_id &&
      invoice.currency === "thb" &&
      invoice.amount_due === o.amount &&
      !invoice.lines.has_more &&
      invoice.lines.data.length === 1 &&
      line.amount === o.amount &&
      line.quantity === 1 &&
      id(line.pricing?.price_details?.price) === o.price_id,
  );
  if (paid)
    verify(
      invoice.status === "paid" &&
        invoice.status_transitions.paid_at &&
        invoice.amount_paid === o.amount &&
        !invoice.amount_paid_off_stripe,
    );
  return {
    start: iso(line.period.start),
    end: iso(line.period.end),
    receipt: invoice.invoice_pdf,
    paid: paid ? iso(invoice.status_transitions.paid_at!) : null,
    outcome: paid ? "paid" : "failed",
  };
}
export async function processEvent(stripe: Stripe, event: Stripe.Event) {
  verify(!event.livemode);
  const db = supabaseAuthAdmin();
  const kind = event.type;
  const base = { event: event.id, kind, time: event.created };
  async function apply(fields: Record<string, unknown>) {
    const { error } = await db.rpc("apply_billing_event", {
      e: { ...base, ...fields },
    });
    if (error) throw error;
  }
  async function lookup(metadata: Stripe.Metadata | null, customer?: string) {
    if (!metadata?.mqs_order) return null;
    const { data, error } = await db
      .from("billing_orders")
      .select("*")
      .eq("id", metadata.mqs_order)
      .single();
    if (error || !data) throw new Error("ORDER_NOT_FOUND");
    const order = data as Order;
    validateMetadata(order, metadata, customer);
    return {
      order,
      fields: {
        order: order.id,
        workspace: order.workspace_id,
        customer,
        method: order.method,
        plan: order.plan,
        amount: order.amount,
        price: order.price_id,
        currency: "thb",
      },
    };
  }
  if (
    kind === "charge.refunded" ||
    kind === "charge.dispute.created" ||
    kind === "radar.early_fraud_warning.created"
  ) {
    return apply({ outcome: "review", ref: event.data.object.id });
  }
  if (
    kind === "payment_intent.succeeded" ||
    kind === "payment_intent.payment_failed" ||
    kind === "payment_intent.canceled"
  ) {
    const intent = event.data.object;
    if (!intent.metadata.mqs_order) return;
    const pi = await stripe.paymentIntents.retrieve(intent.id, {
      expand: ["latest_charge"],
    });
    const found = await lookup(pi.metadata, id(pi.customer));
    if (!found) return;
    const { order, fields } = found;
    verify(
      !pi.livemode &&
        order.method === "promptpay" &&
        order.provider_id === pi.id &&
        pi.currency === "thb" &&
        pi.amount === order.amount,
    );
    const paid = kind === "payment_intent.succeeded";
    if (!paid && pi.status === "succeeded") return;
    const charge =
      typeof pi.latest_charge === "object" ? pi.latest_charge : null;
    if (paid)
      verify(
        pi.status === "succeeded" &&
          pi.amount_received === order.amount &&
          charge?.paid &&
          !charge.refunded &&
          charge.payment_method_details?.type === "promptpay",
      );
    else
      verify(
        pi.status === "canceled" || pi.status === "requires_payment_method",
      );
    const expired =
      pi.status === "canceled" ||
      pi.last_payment_error?.code === "payment_intent_payment_attempt_expired";
    return apply({
      ...fields,
      ref: pi.id,
      outcome: paid ? "paid" : expired ? "expired" : "failed",
      paid: paid ? iso(event.created) : null,
      receipt: paid ? charge?.receipt_url : null,
    });
  }
  let subscription: string | undefined,
    invoice: Stripe.Invoice | undefined,
    session: Stripe.Checkout.Session | undefined;
  switch (kind) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      if (!event.data.object.metadata?.mqs_order) return;
      session = await stripe.checkout.sessions.retrieve(event.data.object.id);
      const found = await lookup(session.metadata, id(session.customer));
      if (!found) return;
      verify(
        !session.livemode &&
          session.mode === "subscription" &&
          found.order.method === "card" &&
          session.id === found.order.provider_id &&
          session.amount_total === found.order.amount &&
          session.currency === "thb",
      );
      if (session.status === "expired")
        return apply({ ...found.fields, ref: session.id, outcome: "expired" });
      subscription = id(session.subscription);
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed":
      invoice = await stripe.invoices.retrieve(event.data.object.id);
      if (kind === "invoice.payment_failed" && invoice.status === "paid")
        return;
      subscription = id(invoice.parent?.subscription_details?.subscription);
      break;
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      subscription = event.data.object.id;
      break;
    default:
      return;
  }
  if (!subscription) return;
  // Always re-read current lifecycle state. Only a paid invoice grants a period.
  const sub = await stripe.subscriptions.retrieve(subscription);
  const found = await lookup(sub.metadata, id(sub.customer));
  if (!found) return;
  const { fields, order } = found;
  const item = sub.items.data[0];
  verify(
    !sub.livemode &&
      order.method === "card" &&
      sub.items.data.length === 1 &&
      !sub.items.has_more &&
      item.quantity === 1 &&
      item.price.id === order.price_id &&
      item.price.unit_amount === order.amount &&
      item.price.currency === "thb",
  );
  if (session) verify(session.id === order.provider_id);
  const renew =
    !sub.cancel_at_period_end &&
    !sub.cancel_at &&
    ["active", "trialing", "past_due"].includes(sub.status);
  await apply({
    ...fields,
    ref: invoice?.id ?? session?.id ?? sub.id,
    subscription,
    raw: sub.status,
    renew,
    next: renew ? iso(item.current_period_end) : null,
    ...(invoice
      ? validateInvoice(order, invoice, kind === "invoice.paid")
      : { outcome: "sync" }),
  });
}
