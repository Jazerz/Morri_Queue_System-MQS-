"use server";
import { z } from "zod";
import { requireBillingOwner } from "@/lib/auth";
import { supabaseAuthAdmin } from "@/lib/supabase/admin";
import { offer, origin, sandbox } from "@/lib/billing/config";
import {
  isPaid,
  day,
  openCard,
  type Paid,
  type Method,
} from "@/lib/billing/plans";
import {
  stripeClient,
  validatePrice,
  tags,
  type Order,
} from "@/lib/billing/stripe";
import type { Result } from "@/components/billing/checkout";
type Response = Result | { error: string };
const unavailable = { error: "ยังไม่สามารถชำระเงินได้ กรุณาลองใหม่ภายหลัง" };
export async function beginCheckout(
  plan: Paid,
  method: Method,
  expected: number,
): Promise<Response> {
  if (
    !sandbox() ||
    !isPaid(plan) ||
    !z.enum(["card", "promptpay"]).safeParse(method).success
  )
    return unavailable;
  const config = offer(plan);
  if (!config || config.amount !== expected)
    return { error: "ราคาเปลี่ยนแปลง กรุณาโหลดหน้านี้ใหม่" };
  try {
    const { user, workspaceId: w, membership: m } = await requireBillingOwner();
    if (!user.email || m.plan === "legacy" || openCard(m)) return unavailable;
    const stripe = stripeClient(),
      db = supabaseAuthAdmin();
    const price = await stripe.prices.retrieve(config[method]);
    const amount = validatePrice(price, plan, method);
    const existing = await db
      .from("stripe_customers")
      .select("customer_id")
      .eq("workspace_id", w)
      .maybeSingle();
    if (existing.error) throw existing.error;
    let customer: string = existing.data?.customer_id;
    if (!customer) {
      const created = await stripe.customers.create(
        { email: user.email, metadata: { workspace: w } },
        { idempotencyKey: "shop-" + w },
      );
      customer = created.id;
      const saved = await db
        .from("stripe_customers")
        .upsert(
          { workspace_id: w, customer_id: customer },
          { onConflict: "workspace_id", ignoreDuplicates: true },
        );
      if (saved.error) throw saved.error;
    }
    const reserved = await db
      .rpc("reserve_checkout", {
        w,
        actor: user.id,
        customer,
        selected: plan,
        channel: method,
        satang: amount,
        price: price.id,
      })
      .single();
    if (reserved.error?.message?.includes("PLAN_CAPACITY"))
      return {
        error:
          "จำนวนกล้องหรือผู้ใช้เกินสิทธิ์ กรุณาปรับที่หน้าสมาชิกก่อนชำระเงิน",
      };
    if (reserved.error)
      return {
        error: "มีรายการชำระเงินอยู่แล้ว โปรดตรวจสอบรายการเดิมก่อนเริ่มใหม่",
      };
    const o = reserved.data as Order;
    if (!o.provider_id && Date.now() - Date.parse(o.created_at) > day * 0.95)
      return unavailable;
    const metadata = tags(o),
      options = { idempotencyKey: "order-" + o.id };
    async function bind(id: string) {
      const saved = await db
        .from("billing_orders")
        .update({ provider_id: id })
        .eq("workspace_id", w)
        .eq("id", o.id)
        .is("provider_id", null);
      if (saved.error) throw saved.error;
    }
    if (method === "card") {
      const url = origin() + "/checkout?plan=" + plan;
      const session = o.provider_id
        ? await stripe.checkout.sessions.retrieve(o.provider_id)
        : await stripe.checkout.sessions.create(
            {
              mode: "subscription",
              customer,
              locale: "th",
              allowed_payment_method_types: ["card"],
              line_items: [{ price: price.id, quantity: 1 }],
              metadata,
              subscription_data: { metadata },
              success_url: url + "&order=" + o.id,
              cancel_url: origin() + "/settings/billing",
              integration_identifier:
                "mqs_" +
                o.id
                  .slice(0, 8)
                  .replace(/[0-9]/g, (d) =>
                    String.fromCharCode(103 + Number(d)),
                  ),
            },
            options,
          );
      if (!o.provider_id) await bind(session.id);
      if (session.status === "expired") return { id: o.id, status: "expired" };
      return { id: o.id, status: "processing", url: session.url ?? undefined };
    }
    // Persist the intent before confirmation so even an immediate webhook can resolve it.
    let pi = o.provider_id
      ? await stripe.paymentIntents.retrieve(o.provider_id)
      : await stripe.paymentIntents.create(
          {
            amount,
            currency: "thb",
            customer,
            metadata,
            allowed_payment_method_types: ["promptpay"],
          },
          options,
        );
    if (!o.provider_id) await bind(pi.id);
    if (pi.status === "requires_payment_method" && !pi.last_payment_error) {
      pi = await stripe.paymentIntents.confirm(
        pi.id,
        {
          payment_method_data: {
            type: "promptpay",
            billing_details: { email: user.email },
          },
          return_url: origin() + "/checkout?plan=" + plan + "&order=" + o.id,
        },
        { idempotencyKey: "confirm-" + o.id },
      );
    }
    const qr = pi.next_action?.promptpay_display_qr_code?.image_url_png;
    return { id: o.id, status: qr ? "waiting" : "processing", qr };
  } catch {
    return unavailable;
  }
}
export async function checkPayment(id: string): Promise<Response> {
  if (!sandbox() || !z.uuid().safeParse(id).success) return unavailable;
  try {
    const { workspaceId } = await requireBillingOwner();
    const db = supabaseAuthAdmin();
    const { data, error } = await db
      .from("billing_orders")
      .select("status,method,subscription_id")
      .eq("workspace_id", workspaceId)
      .eq("id", id)
      .single();
    if (error || !data) return unavailable;
    if (data.status === "paid") {
      // Settlement can commit between the owner check and the order read.
      const { data: current } = await db
        .from("subscriptions")
        .select("starts_at,expires_at")
        .eq("workspace_id", workspaceId)
        .single();
      if (!current?.expires_at) return unavailable;
      return {
        id,
        status: "paid",
        start: current.starts_at,
        end: current.expires_at,
      };
    }
    if (
      data.status === "pending" &&
      data.method === "card" &&
      data.subscription_id
    ) {
      const failed = await db
        .from("payments")
        .select("reference")
        .eq("workspace_id", workspaceId)
        .eq("order_id", id)
        .eq("status", "failed")
        .limit(1);
      if (failed.data?.length) return { id, status: "failed" };
    }
    if (data.status === "pending")
      return { id, status: data.method === "card" ? "processing" : "waiting" };
    return { id, status: data.status };
  } catch {
    return unavailable;
  }
}
export async function openPortal(cancel: boolean) {
  if (!sandbox() || typeof cancel !== "boolean") return null;
  const { workspaceId, membership: m } = await requireBillingOwner();
  if (!m.stripe_subscription_id || (cancel && !m.auto_renew)) return null;
  const { data } = await supabaseAuthAdmin()
    .from("stripe_customers")
    .select("customer_id")
    .eq("workspace_id", workspaceId)
    .single();
  if (!data) return null;
  const portal = await stripeClient().billingPortal.sessions.create({
    customer: data.customer_id,
    return_url: origin() + "/settings/billing",
    locale: "th",
    flow_data: cancel
      ? {
          type: "subscription_cancel",
          subscription_cancel: { subscription: m.stripe_subscription_id },
        }
      : { type: "payment_method_update" },
  });
  return portal.url;
}
