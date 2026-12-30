// Date math anchored to Asia/Kolkata. Every call formats via Intl in the
// IST time zone so the result is the same whether the code runs in a browser
// in the UK, an edge SSR worker in Virginia, or the Mumbai Lambda.
//
// Why not `new Date(iso + "T00:00:00")`: that parses local-midnight and
// drops the arithmetic back to UTC via `toISOString()`. In Asia/Kolkata
// (UTC+5:30), local midnight sits on the previous UTC day, so `+3 days`
// comes out as `+2 days` for anyone browsing from India.

const TZ = "Asia/Kolkata";

export function todayIsoInIst(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Earliest date a visitor can book, in IST. Agreed with Ranjeet (23 Dec):
// every appointment needs at least 3 days' notice.
export const BOOKING_MIN_DAYS_AHEAD = 3;

export function minBookingDateIst(): string {
  return addDaysIso(todayIsoInIst(), BOOKING_MIN_DAYS_AHEAD);
}

// Convert an ISO date-time string ("2026-12-30T10:30:00+05:30" or UTC "Z")
// to the IST calendar date, so the slot-ahead check doesn't drift by a day
// when the slot sits near IST midnight.
export function istDateOf(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

export function isOnOrAfterMinBookingDate(iso: string): boolean {
  const target = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : istDateOf(iso);
  return target >= minBookingDateIst();
}
