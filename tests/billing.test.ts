import { afterEach, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { signupSchema, activate } from "@/lib/billing/signup";
import { demoMode, prices, sandbox } from "@/lib/billing/config";
import {
  benefits,
  cyclePlan,
  saving,
  isPaid,
  calendarEnd,
  remaining,
  reminder,
  day,
  hasAccess,
  type Membership,
} from "@/lib/billing/plans";
import {
  validateInvoice,
  validateMetadata,
  processEvent,
} from "@/lib/billing/events";
import { tags, validatePrice, type Order } from "@/lib/billing/stripe";
import { POST } from "@/app/api/stripe/webhook/route";
import { beginCheckout } from "@/app/checkout/actions";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));
const { rpc, owner, record } = vi.hoisted(() => ({
  rpc: vi.fn(),
  owner: vi.fn(),
  record: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireBillingOwner: owner }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAuthAdmin: () => ({
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ single: record }) }) }),
  }),
}));
const order: Order = {
  id: "order",
  workspace_id: "w",
  customer_id: "cus",
  method: "card",
  price_id: "price_C",
  amount: 1,
  plan: "monthly",
  status: "pending",
  provider_id: "cs",
  created_at: "",
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
function config() {
  for (const [k, v] of Object.entries({
    MQS_BILLING_ENABLED: "true",
    MQS_BILLING_DEMO_MODE: "false",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    STRIPE_SECRET_KEY: "rk_test_fake",
    STRIPE_WEBHOOK_SECRET: "whsec_test",
    SUPABASE_SECRET_KEY: "fake",
    MQS_MONTHLY_SATANG: "1",
    STRIPE_MONTHLY_PRODUCT_ID: "prod_x",
    STRIPE_MONTHLY_RECURRING_PRICE_ID: "price_C",
    STRIPE_MONTHLY_ONETIME_PRICE_ID: "price_P",
  }))
    vi.stubEnv(k, v);
}
it("normalizes registration and rejects weak, mismatched and unaccepted signups", () => {
  const input = {
    shop: "Shop",
    name: "owner",
    phone: "+66 89-123-4567",
    email: "A@shop.test",
    password: "test!password9",
    confirm: "test!password9",
    accepted: "on",
  };
  expect(signupSchema.parse(input)).toMatchObject({
    phone: "0891234567",
    email: "a@shop.test",
  });
  for (const bad of [
    { confirm: "wrong" },
    { password: "test", confirm: "test" },
    { accepted: "" },
    { email: "x" },
  ])
    expect(signupSchema.safeParse({ ...input, ...bad }).success).toBe(false);
});
it("requires a verified Auth identity before server-side activation", async () => {
  config();
  vi.stubEnv("MQS_PUBLIC_REGISTRATION_ENABLED", "true");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test");
  vi.stubEnv("MQS_TERMS_URL", "https://example.test/terms");
  vi.stubEnv("MQS_PRIVACY_URL", "https://example.test/privacy");
  const user = { id: "owner", email_confirmed_at: "" };
  const db = {
    auth: { getUser: async () => ({ data: { user } }) },
  } as unknown as SupabaseClient;
  expect(await activate(db)).toBe(false);
  expect(rpc).not.toHaveBeenCalled();
  user.email_confirmed_at = new Date().toISOString();
  rpc.mockResolvedValue({ data: "workspace" });
  expect(await activate(db)).toBe(true);
  expect(rpc).toHaveBeenCalledWith("activate_trial", { p_user: "owner" });
});
it("disables incomplete catalog, credentials, live keys and any payment in preview", async () => {
  config();
  vi.stubEnv("MQS_MONTHLY_SATANG", "");
  expect(prices().monthly).toBeNull();
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  expect(sandbox()).toBeNull();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_fake");
  expect(sandbox()).toBeNull();
  config();
  vi.stubEnv("MQS_BILLING_DEMO_MODE", "true");
  vi.stubEnv("NODE_ENV", "development");
  expect(demoMode()).toBe(true);
  expect(await beginCheckout("monthly", "card", 1)).toHaveProperty("error");
  expect(owner).not.toHaveBeenCalled();
  vi.stubEnv("NODE_ENV", "production");
  expect(demoMode()).toBe(false);
  expect(sandbox()).toBeNull();
});
it("rejects forged prices, wrong customers and unauthorized attempts", async () => {
  config();
  await beginCheckout("monthly", "card", 2);
  expect(owner).not.toHaveBeenCalled();
  owner.mockRejectedValueOnce(new Error("admin"));
  expect(await beginCheckout("monthly", "card", 1)).toHaveProperty("error");
  expect(rpc).not.toHaveBeenCalled();
  expect(() => validateMetadata(order, tags(order), "someone")).toThrow();
  const price = {
    id: "price_C",
    active: true,
    product: "prod_x",
    billing_scheme: "per_unit",
    unit_amount: 1,
    currency: "thb",
    recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
  } as Stripe.Price;
  expect(validatePrice(price, "monthly", "card")).toBe(1);
  expect(() =>
    validatePrice({ ...price, currency: "usd" }, "monthly", "card"),
  ).toThrow();
});
it("uses Bangkok month boundaries and reminds through 7, 3, 1 and expiry", () => {
  expect(
    new Date(
      calendarEnd(Date.parse("2028-02-28T18:00Z"), "yearly"),
    ).toISOString(),
  ).toBe("2029-02-27T18:00:00.000Z");
  const t = Date.parse("2028-01-30T18:00Z");
  const m = {
    expires_at: new Date(t).toISOString(),
    plan: "trial",
    status: "trialing",
  } as Membership;
  for (const n of [7, 3, 1]) {
    expect(remaining(m, t - day * n)).toBe(n);
    expect(reminder(m, t - day * n)).toContain(n + " วัน");
  }
  expect(hasAccess(m, t)).toBe(false);
  expect(reminder(m, t)).toContain("หมดอายุแล้ว");
});
it("verifies the exact raw webhook body and refuses live events", async () => {
  config();
  const stripe = new Stripe("rk_test_fake");
  const send = (live: boolean, tampered = false) => {
    const payload = JSON.stringify({
      id: "evt",
      type: "unrelated",
      livemode: live,
      data: { object: {} },
    });
    const sig = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: "whsec_test",
    });
    return POST(
      new Request("https://app.test/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": sig },
        body: payload + (tampered ? " " : ""),
      }),
    );
  };
  expect((await send(false, true)).status).toBe(400);
  expect((await send(true)).status).toBe(400);
  expect((await send(false)).status).toBe(200);
});
it("checks Stripe PromptPay charge details and persists success only after verification", async () => {
  const o = { ...order, method: "promptpay", provider_id: "pi" } as Order;
  record.mockResolvedValue({ data: o });
  rpc.mockResolvedValue({ error: null });
  const pi = {
    id: "pi",
    customer: "cus",
    metadata: tags(o),
    amount: 1,
    amount_received: 1,
    status: "succeeded",
    currency: "thb",
    latest_charge: {
      paid: true,
      payment_method_details: { type: "promptpay" },
    },
  };
  const stripe = {
    paymentIntents: { retrieve: async () => pi },
  } as unknown as Stripe;
  const event = {
    id: "evt",
    created: 1234,
    type: "payment_intent.succeeded",
    data: { object: pi },
  } as unknown as Stripe.Event;
  await processEvent(stripe, event);
  expect(rpc).toHaveBeenCalledWith("apply_billing_event", {
    e: expect.objectContaining({
      outcome: "paid",
      workspace: "w",
      amount: 1,
      ref: "pi",
    }),
  });
  pi.amount_received = 0;
  await expect(processEvent(stripe, event)).rejects.toThrow();
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("requires full Stripe settlement for the matching recurring price", () => {
  const invoice = {
    currency: "thb",
    customer: "cus",
    status: "paid",
    amount_paid: 1,
    amount_due: 1,
    status_transitions: { paid_at: 100 },
    lines: {
      data: [
        {
          amount: 1,
          quantity: 1,
          pricing: { price_details: { price: "price_C" } },
          period: { start: 100, end: 200 },
        },
      ],
    },
  } as Stripe.Invoice;
  expect(validateInvoice(order, invoice, true).outcome).toBe("paid");
  expect(() =>
    validateInvoice(order, { ...invoice, amount_paid_off_stripe: 1 }, true),
  ).toThrow();
  expect(() =>
    validateInvoice(order, { ...invoice, amount_paid: 0 }, true),
  ).toThrow();
});

it("separates tier limits, cycles, annual savings and sandbox IDs", () => {
  config();
  expect(benefits("trial")).toEqual(benefits("max_yearly"));
  expect(benefits("monthly")).toEqual({
    cameras: 10,
    members: 2,
    advanced: false,
  });
  expect(benefits("max_monthly")).toEqual({
    cameras: 50,
    members: 8,
    advanced: true,
  });
  expect(benefits("legacy").cameras).toBeNull();
  expect(isPaid("legacy")).toBe(false);
  expect(isPaid(["max_yearly"])).toBe(false);
  expect(cyclePlan(true, true)).toBe("max_yearly");
  expect(cyclePlan(false, false)).toBe("monthly");
  const p = { monthly: 2, yearly: 20, max_monthly: 3, max_yearly: 30 };
  expect(saving(p, "max_yearly")).toBe(6);
  expect(saving(p, "yearly")).toBe(4);
  expect(prices().max_monthly).toBeNull();
  vi.stubEnv("MQS_MAX_YEARLY_SATANG", "3");
  vi.stubEnv("STRIPE_MAX_YEARLY_PRODUCT_ID", "prod_max");
  vi.stubEnv("STRIPE_MAX_YEARLY_ONETIME_PRICE_ID", "price_mp");
  vi.stubEnv("STRIPE_MAX_YEARLY_RECURRING_PRICE_ID", "price_mc");
  expect(prices().max_yearly).toBe(3);
  const price = {
    id: "price_mc",
    active: true,
    product: "prod_max",
    unit_amount: 3,
    currency: "thb",
    billing_scheme: "per_unit",
    recurring: { interval: "year", interval_count: 1, usage_type: "licensed" },
  } as Stripe.Price;
  expect(validatePrice(price, "max_yearly", "card")).toBe(3);
  expect(() => validatePrice(price, "monthly", "card")).toThrow();
  expect(calendarEnd(0, "max_monthly")).toBe(calendarEnd(0, "monthly"));
  expect(calendarEnd(0, "max_yearly")).toBe(calendarEnd(0, "yearly"));
});
