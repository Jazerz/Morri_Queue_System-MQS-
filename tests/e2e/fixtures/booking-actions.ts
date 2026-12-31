import type {
  ActionResult,
  BookingInput,
  Status,
} from "../../../src/lib/types";

// Test-only transport: the production form still executes its validation and
// availability checks; Playwright supplies an isolated booking API.
export async function saveFinancial(): Promise<ActionResult> {
  throw new Error("Financial writes are disabled in this booking fixture");
}
export async function saveBooking(input: BookingInput): Promise<ActionResult> {
  const response = await fetch("/test-booking-save", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return response.json();
}

export async function changeStatus(
  id: string,
  version: number,
  status: Status,
): Promise<ActionResult> {
  const response = await fetch("/test-booking-status", {
    method: "POST",
    body: JSON.stringify({ id, version, status }),
  });
  return response.json();
}

export async function saveBookingNotes(
  id: string,
  version: number,
  notes = "",
): Promise<ActionResult> {
  const response = await fetch("/test-booking-notes", {
    method: "POST",
    body: JSON.stringify({ id, version, notes }),
  });
  return response.json();
}
