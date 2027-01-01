import { processEvent } from "@/lib/billing/events";
import { stripeClient } from "@/lib/billing/stripe";
import { sandbox } from "@/lib/billing/config";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!sandbox()) return new Response(null, { status: 404 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response(null, { status: 400 });
  const stripe = stripeClient();
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      Buffer.from(await request.arrayBuffer()),
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
    if (event.livemode) return new Response(null, { status: 400 });
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await processEvent(stripe, event);
    return new Response(null, { status: 200 });
  } catch {
    return new Response(null, { status: 500 });
  }
}
