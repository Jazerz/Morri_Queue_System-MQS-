import {
  Bike,
  Check,
  CircleAlert,
  MapPin,
  Package,
  Truck,
  Undo2,
} from "lucide-react";
import {
  recipientName,
  type Direction,
  type Shipment,
  type TrackingBooking,
  type TrackingStatus,
} from "@/lib/tracking";

const steps = [
  { label: "รับเข้าระบบ", icon: Package },
  { label: "ระหว่างขนส่ง", icon: Truck },
  { label: "ออกไปนำจ่าย", icon: Bike },
  { label: "นำจ่ายสำเร็จ", icon: Check },
];

const currentStep: Record<TrackingStatus, number> = {
  pending_tracking: -1,
  pending_acceptance: -1,
  accepted: 0,
  in_transit: 1,
  arrived_destination: 1,
  out_for_delivery: 2,
  delivered: 3,
  delivery_failed: 2,
  returned_to_sender: 1,
  not_found: -1,
  unknown: -1,
};

const exceptions = {
  delivery_failed: { label: "นำจ่ายไม่สำเร็จ", icon: CircleAlert },
  returned_to_sender: { label: "ตีกลับ", icon: Undo2 },
};

export function DeliveryOverview({
  booking,
  direction,
  shipment,
  returnAddress,
}: {
  booking: TrackingBooking;
  direction: Direction;
  shipment?: Shipment;
  returnAddress?: string;
}) {
  const status = shipment?.tracking_status ?? "pending_tracking";
  const current = currentStep[status];
  const exception =
    status === "delivery_failed" || status === "returned_to_sender"
      ? exceptions[status]
      : undefined;
  const address =
    direction === "return" ? returnAddress : booking.address?.trim();

  return (
    <>
      <ol className="ems-progress" aria-label="ขั้นตอนการจัดส่ง">
        {steps.map((step, index) => {
          const active = index === current;
          const { label, icon: Icon } = active && exception ? exception : step;
          return (
            <li
              key={step.label}
              aria-current={active ? "step" : undefined}
              className={index <= current ? "reached" : undefined}
              data-state={active ? status : undefined}
            >
              <span>
                <Icon aria-hidden="true" />
              </span>
              {label}
            </li>
          );
        })}
      </ol>
      <div className="ems-destination">
        <MapPin size={19} aria-hidden="true" />
        <div>
          <small>ผู้รับ • MQS-{booking.reference}</small>
          <strong>{recipientName(booking, direction)}</strong>
          {address !== undefined && (
            <p>
              {address ||
                (direction === "return"
                  ? "ยังไม่ระบุที่อยู่รับคืนของร้าน"
                  : "ยังไม่ระบุที่อยู่จัดส่ง")}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
