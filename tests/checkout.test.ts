import { beforeEach, expect, it, vi } from "vitest";
import {
  beginCheckout,
  openPortal,
  checkPayment,
} from "@/app/checkout/actions";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  price: vi.fn(),
  session: vi.fn(),
  create: vi.fn(),
  confirm: vi.fn(),
  portal: vi.fn(),
  reservation: vi.fn(),
  authorize: vi.fn(),
  bind: vi.fn(),
  scope: vi.fn(),
  read: vi.fn(),
}));
vi.mock("stripe", () => ({
  default: class {
    prices = { retrieve: mocks.price };
    checkout = { sessions: { create: mocks.session } };
    paymentIntents = { create: mocks.create, confirm: mocks.confirm };
    billingPortal = { sessions: { create: mocks.portal } };
  },
}));
vi.mock("@/lib/auth", () => ({ requireBillingOwner: mocks.authorize }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAuthAdmin: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (k: string, v: string) => {
          mocks.scope(table, k, v);
          return query;
        },
        maybeSingle: async () => ({ data: { customer_id: "cus" } }),
        single: mocks.read,
        update: (data: unknown) => {
          mocks.bind(data);
          return query;
        },
        is: async () => ({ error: null }),
      };
      return query;
    },
    rpc: (name: string, args: unknown) => ({
      single: () => mocks.reservation(name, args),
    }),
  }),
}));
const context = {
  user: { id: "user", email: "owner@example.com" },
  workspaceId: "shop",
  membership: { plan: "trial" },
};
const id = randomUUID();
beforeEach(() => {
  vi.resetAllMocks();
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
  mocks.authorize.mockResolvedValue(context);
  mocks.price.mockImplementation(async (id: string) => ({
    id,
    product: "prod_x",
    active: true,
    billing_scheme: "per_unit",
    unit_amount: 1,
    currency: "thb",
    type: id === "price_P" ? "one_time" : "recurring",
    recurring:
      id === "price_C"
        ? { interval: "month", interval_count: 1, usage_type: "licensed" }
        : null,
  }));
  mocks.reservation.mockImplementation((_, args) => ({
    data: {
      id,
      plan: "monthly",
      workspace_id: "shop",
      price_id: args.price,
      customer_id: "cus",
      created_at: new Date().toISOString(),
    },
  }));
});
it("binds a one-time PromptPay intent before confirmation, without granting access", async () => {
  mocks.create.mockResolvedValue({
    id: "pi",
    status: "requires_payment_method",
  });
  mocks.confirm.mockResolvedValue({
    next_action: {
      promptpay_display_qr_code: { image_url_png: "https://example.test/qr" },
    },
  });
  expect(await beginCheckout("monthly", "promptpay", 1)).toMatchObject({
    id,
    status: "waiting",
    qr: "https://example.test/qr",
  });
  expect(mocks.create).toHaveBeenCalledWith(
    expect.objectContaining({
      currency: "thb",
      amount: 1,
      allowed_payment_method_types: ["promptpay"],
    }),
    { idempotencyKey: "order-" + id },
  );
  expect(mocks.bind.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.confirm.mock.invocationCallOrder[0],
  );
  expect(mocks.session).not.toHaveBeenCalled();
  expect(mocks.reservation).toHaveBeenCalledExactlyOnceWith(
    "reserve_checkout",
    expect.objectContaining({ actor: "user", w: "shop", price: "price_P" }),
  );
});
it("reads the committed membership dates after observing a paid order", async () => {
  const start = "2028-04-01T00:00:00Z";
  const end = "2028-05-01T00:00:00Z";
  mocks.read
    .mockResolvedValueOnce({ data: { status: "paid", method: "promptpay" } })
    .mockResolvedValueOnce({ data: { starts_at: start, expires_at: end } });
  expect(await checkPayment(id)).toEqual({ id, status: "paid", start, end });
  expect(mocks.scope).toHaveBeenCalledWith(
    "subscriptions",
    "workspace_id",
    "shop",
  );
});
it("creates Stripe Billing with server-selected price, returns to a scoped pending order, and cancels via portal", async () => {
  mocks.session.mockResolvedValue({
    id: "cs",
    url: "https://example.test/stripe",
  });
  expect(await beginCheckout("monthly", "card", 1)).toMatchObject({
    status: "processing",
    url: "https://example.test/stripe",
  });
  expect(mocks.session).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: "subscription",
      customer: "cus",
      line_items: [{ price: "price_C", quantity: 1 }],
      subscription_data: {
        metadata: expect.objectContaining({ workspace: "shop", mqs_order: id }),
      },
    }),
    { idempotencyKey: "order-" + id },
  );
  mocks.read.mockResolvedValueOnce({
    data: { status: "pending", method: "card" },
  });
  expect(await checkPayment(id)).toEqual({ id, status: "processing" });
  expect(mocks.scope).toHaveBeenCalledWith(
    "billing_orders",
    "workspace_id",
    "shop",
  );
  mocks.authorize.mockResolvedValue({
    ...context,
    membership: {
      stripe_subscription_id: "sub",
      auto_renew: true,
      stripe_status: "active",
    },
  });
  mocks.read.mockResolvedValueOnce({ data: { customer_id: "cus" } });
  mocks.portal.mockResolvedValue({ url: "https://example.test/portal" });
  expect(await openPortal(true)).toBe("https://example.test/portal");
  expect(mocks.portal).toHaveBeenCalledWith(
    expect.objectContaining({
      customer: "cus",
      flow_data: {
        type: "subscription_cancel",
        subscription_cancel: { subscription: "sub" },
      },
    }),
  );
  expect(await beginCheckout("monthly", "card", 1)).toHaveProperty("error");
  expect(mocks.session).toHaveBeenCalledTimes(1);
});
