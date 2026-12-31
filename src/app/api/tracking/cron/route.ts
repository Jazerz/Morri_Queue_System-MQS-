import { timingSafeEqual } from "node:crypto";
import { syncTracking } from "@/lib/tracking-sync";

export async function POST(request: Request) {
  const key = process.env.TRACKING_CRON_SECRET;
  const auth = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + key);
  if (
    !key ||
    key.length < 32 ||
    auth.length !== expected.length ||
    !timingSafeEqual(auth, expected)
  )
    return new Response(null, { status: 401 });
  if (process.env.TRACKING_AUTO_SYNC_ENABLED !== "true")
    return new Response(null, { status: 404 });
  try {
    const result = await syncTracking(null, true);
    return Response.json(result, { status: result.error ? 503 : 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
