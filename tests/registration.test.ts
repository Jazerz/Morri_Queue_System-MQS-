import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { register } from "@/app/register/actions";
import { GET } from "@/app/auth/confirm/route";

const { rpc, signUp, verifyOtp, getUser, signOut } = vi.hoisted(() => ({
  rpc: vi.fn(),
  signUp: vi.fn(),
  verifyOtp: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(url);
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signUp } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAuthAdmin: () => ({ rpc }) }));
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({ auth: { verifyOtp, getUser, signOut } }),
}));

function form() {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    shop: "ร้านทดสอบ",
    name: "เจ้าของ ทดสอบ",
    phone: "0891234567",
    email: "Owner@example.test",
    password: "test-password-9",
    confirm: "test-password-9",
    accepted: "on",
  }))
    f.set(k, v);
  return f;
}
const confirm = () =>
  GET(
    new Request(
      "https://example.test/auth/confirm?token_hash=example&type=email",
    ),
  );
beforeEach(() => {
  vi.resetAllMocks();
  for (const [k, v] of Object.entries({
    MQS_PUBLIC_REGISTRATION_ENABLED: "true",
    MQS_BILLING_DEMO_MODE: "false",
    NEXT_PUBLIC_APP_URL: "https://example.test",
    NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test",
    SUPABASE_SECRET_KEY: "fake",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fake",
    MQS_TERMS_URL: "https://example.test/terms",
    MQS_PRIVACY_URL: "https://example.test/privacy",
  }))
    vi.stubEnv(k, v);
});
afterEach(() => {
  vi.unstubAllEnvs();
});
it("binds the server-issued request, then activates only after email verification", async () => {
  rpc
    .mockResolvedValueOnce({ data: "request" })
    .mockResolvedValueOnce({ data: "workspace" });
  signUp.mockResolvedValue({ data: { session: null } });
  expect((await register(undefined, form())).ok).toBe(true);
  expect(signUp).toHaveBeenCalledWith(
    expect.objectContaining({
      email: "owner@example.test",
      options: {
        emailRedirectTo: "https://example.test/auth/confirm",
        data: { mqs_request: "request" },
      },
    }),
  );
  expect(rpc).toHaveBeenCalledTimes(1);
  verifyOtp.mockResolvedValue({ error: null });
  getUser.mockResolvedValue({
    data: { user: { id: "owner", email_confirmed_at: "2027-01-01" } },
  });
  await expect(confirm()).rejects.toThrow("/dashboard?welcome=1");
  expect(verifyOtp).toHaveBeenCalledWith({
    token_hash: "example",
    type: "email",
  });
  expect(rpc).toHaveBeenLastCalledWith("activate_trial", { p_user: "owner" });
});
it("stops disabled registrations and never consumes a verification link while disabled", async () => {
  vi.stubEnv("MQS_PUBLIC_REGISTRATION_ENABLED", "false");
  expect((await register(undefined, form())).ok).toBe(false);
  await expect(confirm()).rejects.toThrow("/login?verification=failed");
  expect(rpc).not.toHaveBeenCalled();
  expect(signUp).not.toHaveBeenCalled();
  expect(verifyOtp).not.toHaveBeenCalled();
});
it("returns a generic response for duplicates and stops rate-limited requests before Auth", async () => {
  rpc
    .mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ error: { message: "RATE_LIMIT" } });
  const duplicate = await register(undefined, form());
  expect(duplicate.ok).toBe(true);
  expect((await register(undefined, form())).ok).toBe(false);
  expect(signUp).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: "request" });
  signUp.mockResolvedValueOnce({ error: { code: "user_already_exists" } });
  expect(await register(undefined, form())).toEqual(duplicate);
});
it("rejects expired email tokens and logs out a verified user whose trial was denied", async () => {
  verifyOtp
    .mockResolvedValueOnce({ error: { code: "otp_expired" } })
    .mockResolvedValueOnce({ error: null });
  await expect(confirm()).rejects.toThrow("/login?verification=failed");
  expect(rpc).not.toHaveBeenCalled();
  getUser.mockResolvedValue({
    data: { user: { id: "owner", email_confirmed_at: "2027-01-01" } },
  });
  rpc.mockResolvedValueOnce({ error: { message: "VERIFICATION_REQUIRED" } });
  await expect(confirm()).rejects.toThrow("/login?verification=failed");
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
});
