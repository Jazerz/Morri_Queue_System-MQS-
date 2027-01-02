import { requireAdmin } from "@/lib/auth";
import { activeBookings } from "@/lib/tracking-data";
import { benefits } from "@/lib/billing/plans";
import { trackingConfigured } from "@/lib/tracking-sync";
import { TrackingDashboard } from "@/components/tracking-dashboard";

export default async function TrackingPage() {
  const { db, shop, membership } = await requireAdmin();
  const bookings = await activeBookings(db);
  return (
    <TrackingDashboard
      advanced={benefits(membership.plan).advanced}
      automatic={
        trackingConfigured() &&
        process.env.TRACKING_AUTO_SYNC_ENABLED === "true" &&
        (process.env.TRACKING_CRON_SECRET?.length ?? 0) >= 32
      }
      bookings={bookings.map((b) => ({ ...b, shopName: shop.name }))}
      returnAddress={
        shop.return_address ||
        (membership.plan === "legacy"
          ? (process.env.TRACKING_RETURN_ADDRESS?.trim() ?? "")
          : "")
      }
    />
  );
}
