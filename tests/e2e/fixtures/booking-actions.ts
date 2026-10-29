import type { ActionResult, BookingInput } from "../../../src/lib/types";

// Test-only transport: the production form still executes its validation and
// availability checks; Playwright supplies an isolated booking API.
export async function saveBooking(input: BookingInput): Promise<ActionResult> {
  const response = await fetch("/test-booking-save", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return response.json();
}
